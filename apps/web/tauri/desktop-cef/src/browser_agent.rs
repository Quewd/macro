//! Agent control of the in-app browser: a local MCP server whose tools open,
//! read, click, type into and screenshot the app's own browser tabs.
//!
//! An agent on this Mac (Claude Code, Codex, a macrod session) connects to
//! `http://127.0.0.1:<port>/mcp` with the bearer token the app writes to
//! `browser-mcp.json` in its local data directory. Each tool reaches only
//! `quewd-browser-*` webviews, through Chromium's DevTools protocol inside the
//! app process: no remote-debugging port is opened, and neither the app's own
//! webview nor the user's own Chrome is ever reachable. A tab an agent opens
//! appears as a browser split, so the user watches it work.
//!
//! Nothing a tool types is logged or stored.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex, OnceLock},
    time::Duration,
};

use app_lib::AppRuntime;
use navigation_plugin::BROWSER_WEBVIEW_PREFIX;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, EventTarget, Manager, Url, Webview};
use tauri_runtime_cef::{DevToolsProtocol, WebviewCefExt, allocate_devtools_message_id};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::oneshot,
};

/// The port tried first, so a client's saved config keeps working; any free
/// port when it is taken.
const PREFERRED_PORT: u16 = 47615;
const CONFIG_FILE: &str = "browser-mcp.json";
/// Asks the web UI to show an agent's tab in a browser split.
const OPEN_EVENT: &str = "quewd-browser://agent-open";
const CDP_TIMEOUT: Duration = Duration::from_secs(20);
const MAX_REQUEST: usize = 1 << 20;
const MAX_TEXT: usize = 12_000;
/// How long one request may take, reading it included.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);
/// Requests served at once; more wait for a free slot.
const MAX_CONNECTIONS: usize = 8;

type Pending = Mutex<HashMap<i32, oneshot::Sender<(bool, Vec<u8>)>>>;

fn pending() -> &'static Pending {
    static PENDING: OnceLock<Pending> = OnceLock::new();
    PENDING.get_or_init(Default::default)
}

/// Routes DevTools results of a browser tab to the requests waiting on them.
/// Called once for each tab as it opens.
pub fn observe(webview: &Webview<AppRuntime>) {
    let _ = webview.on_dev_tools_protocol(|message| {
        if let DevToolsProtocol::MethodResult {
            message_id,
            success,
            result,
        } = message
            && let Some(waiter) = pending().lock().unwrap().remove(&message_id)
        {
            let _ = waiter.send((success, result));
        }
    });
}

/// Sends one DevTools command to a browser tab and waits for its result.
async fn cdp(webview: &Webview<AppRuntime>, method: &str, params: Value) -> Result<Value, String> {
    let id = allocate_devtools_message_id().map_err(|e| e.to_string())?;
    let (tx, rx) = oneshot::channel();
    pending().lock().unwrap().insert(id, tx);
    let message = json!({ "id": id, "method": method, "params": params }).to_string();
    if let Err(error) = webview.send_dev_tools_message(message.as_bytes()) {
        pending().lock().unwrap().remove(&id);
        return Err(error.to_string());
    }
    let (success, result) = match tokio::time::timeout(CDP_TIMEOUT, rx).await {
        Ok(Ok(answer)) => answer,
        _ => {
            pending().lock().unwrap().remove(&id);
            return Err(format!("{method} timed out"));
        }
    };
    let value: Value = serde_json::from_slice(&result).unwrap_or(Value::Null);
    if success {
        Ok(value)
    } else {
        Err(value
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("DevTools command failed")
            .to_string())
    }
}

/// A PNG of what the tab shows now, base64-encoded.
pub async fn capture(webview: &Webview<AppRuntime>) -> Result<String, String> {
    let shot = cdp(
        webview,
        "Page.captureScreenshot",
        json!({ "format": "png" }),
    )
    .await?;
    shot.get("data")
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| "no screenshot".to_string())
}

/// Runs `expression` in the tab's page and returns its JSON value.
async fn evaluate(webview: &Webview<AppRuntime>, expression: &str) -> Result<Value, String> {
    let answer = cdp(
        webview,
        "Runtime.evaluate",
        json!({ "expression": expression, "returnByValue": true, "awaitPromise": true }),
    )
    .await?;
    if let Some(exception) = answer.get("exceptionDetails") {
        return Err(exception
            .pointer("/exception/description")
            .and_then(Value::as_str)
            .unwrap_or("script failed")
            .to_string());
    }
    Ok(answer
        .pointer("/result/value")
        .cloned()
        .unwrap_or(Value::Null))
}

fn tabs(app: &AppHandle<AppRuntime>) -> Vec<Webview<AppRuntime>> {
    let mut tabs: Vec<_> = app
        .webviews()
        .into_values()
        .filter(|webview| navigation_plugin::is_browser_webview(webview.label()))
        .collect();
    tabs.sort_by(|a, b| a.label().cmp(b.label()));
    tabs
}

fn tab_id(webview: &Webview<AppRuntime>) -> String {
    webview
        .label()
        .trim_start_matches(BROWSER_WEBVIEW_PREFIX)
        .to_string()
}

/// The tab an agent named, or the only open one.
fn pick_tab(app: &AppHandle<AppRuntime>, args: &Value) -> Result<Webview<AppRuntime>, String> {
    let open = tabs(app);
    match args.get("tab").and_then(Value::as_str) {
        Some(id) => open
            .into_iter()
            .find(|webview| tab_id(webview) == id)
            .ok_or_else(|| format!("no browser tab {id}; call browser_tabs")),
        None => match open.len() {
            1 => Ok(open.into_iter().next().unwrap()),
            0 => Err("no browser tab is open; call browser_open".into()),
            _ => Err("several tabs are open; pass `tab` (see browser_tabs)".into()),
        },
    }
}

fn web_url(text: &str) -> Result<Url, String> {
    let url = Url::parse(text).map_err(|_| "invalid url".to_string())?;
    if matches!(url.scheme(), "http" | "https") {
        Ok(url)
    } else {
        Err("only http(s) pages open in the browser".into())
    }
}

/// Labels the page's visible controls with `data-quewd-ref` and returns its
/// title, address, text and those controls. Field values are never read.
const READ_SCRIPT: &str = r#"(() => {
  const MAX = __MAX__;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const name = (el) => (el.getAttribute('aria-label') || el.labels?.[0]?.innerText ||
    el.getAttribute('placeholder') || el.innerText || el.getAttribute('title') ||
    el.getAttribute('name') || (el.type === 'submit' || el.type === 'button' ? el.getAttribute('value') : '') || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  document.querySelectorAll('[data-quewd-ref]').forEach((el) => el.removeAttribute('data-quewd-ref'));
  const controls = [];
  const sel = 'a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=checkbox],[role=tab],[role=menuitem],[contenteditable=true]';
  for (const el of document.querySelectorAll(sel)) {
    if (!visible(el) || controls.length >= 200) continue;
    const ref = controls.length + 1;
    el.setAttribute('data-quewd-ref', String(ref));
    const tag = el.tagName.toLowerCase();
    const type = el.getAttribute('type');
    controls.push(`[${ref}] ${tag}${type ? `(${type})` : ''} ${JSON.stringify(name(el))}`);
  }
  const text = (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n');
  return {
    title: document.title,
    url: location.href,
    text: text.length > MAX ? text.slice(0, MAX) + '\n…' : text,
    controls,
  };
})()"#;

/// Scrolls control `ref` into view and returns its center, in CSS pixels.
fn locate_script(reference: u64) -> String {
    format!(
        r#"(() => {{
  const el = document.querySelector('[data-quewd-ref="{reference}"]');
  if (!el) return null;
  el.scrollIntoView({{ block: 'center', inline: 'center' }});
  const r = el.getBoundingClientRect();
  return {{ x: r.left + r.width / 2, y: r.top + r.height / 2 }};
}})()"#
    )
}

fn focus_script(reference: u64) -> String {
    format!(
        r#"(() => {{
  const el = document.querySelector('[data-quewd-ref="{reference}"]');
  if (!el) return false;
  el.scrollIntoView({{ block: 'center' }});
  el.focus();
  if (typeof el.select === 'function') el.select();
  else if (el.isContentEditable) document.execCommand('selectAll');
  return true;
}})()"#
    )
}

fn reference(args: &Value) -> Result<u64, String> {
    args.get("ref")
        .and_then(Value::as_u64)
        .ok_or_else(|| "pass `ref`, a control number from browser_read".to_string())
}

async fn click(webview: &Webview<AppRuntime>, args: &Value) -> Result<Value, String> {
    let at = evaluate(webview, &locate_script(reference(args)?)).await?;
    let (Some(x), Some(y)) = (
        at.get("x").and_then(Value::as_f64),
        at.get("y").and_then(Value::as_f64),
    ) else {
        return Err("that control is gone; call browser_read again".into());
    };
    for kind in ["mousePressed", "mouseReleased"] {
        cdp(
            webview,
            "Input.dispatchMouseEvent",
            json!({ "type": kind, "x": x, "y": y, "button": "left", "clickCount": 1 }),
        )
        .await?;
    }
    Ok(json!("clicked"))
}

async fn type_text(webview: &Webview<AppRuntime>, args: &Value) -> Result<Value, String> {
    let text = args
        .get("text")
        .and_then(Value::as_str)
        .ok_or_else(|| "pass `text`".to_string())?;
    if evaluate(webview, &focus_script(reference(args)?)).await? != Value::Bool(true) {
        return Err("that control is gone; call browser_read again".into());
    }
    cdp(webview, "Input.insertText", json!({ "text": text })).await?;
    if args.get("submit").and_then(Value::as_bool) == Some(true) {
        for kind in ["keyDown", "keyUp"] {
            cdp(
                webview,
                "Input.dispatchKeyEvent",
                json!({ "type": kind, "key": "Enter", "code": "Enter",
                        "windowsVirtualKeyCode": 13, "text": "\r" }),
            )
            .await?;
        }
    }
    Ok(json!("typed"))
}

/// Opens a tab for an agent: the web UI shows it in a new browser split.
async fn open(app: &AppHandle<AppRuntime>, args: &Value) -> Result<Value, String> {
    let url = web_url(
        args.get("url")
            .and_then(Value::as_str)
            .ok_or_else(|| "pass `url`".to_string())?,
    )?;
    let id = uuid_like();
    app.emit_to(
        EventTarget::webview("main"),
        OPEN_EVENT,
        json!({ "id": id, "url": url.as_str() }),
    )
    .map_err(|e| e.to_string())?;
    let label = format!("{BROWSER_WEBVIEW_PREFIX}{id}");
    for _ in 0..100 {
        if app.get_webview(&label).is_some() {
            return Ok(json!({ "tab": id, "url": url.as_str() }));
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Err("the app did not open the tab; is the Quewd window open?".into())
}

fn uuid_like() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    format!("agent-{nanos:x}")
}

async fn call_tool(
    app: &AppHandle<AppRuntime>,
    name: &str,
    args: Value,
) -> Result<Vec<Value>, String> {
    let text = |value: Value| {
        let body = match value {
            Value::String(s) => s,
            other => serde_json::to_string_pretty(&other).unwrap_or_default(),
        };
        vec![json!({ "type": "text", "text": body })]
    };
    match name {
        "browser_tabs" => {
            let list: Vec<Value> = tabs(app)
                .iter()
                .map(|webview| {
                    json!({
                        "tab": tab_id(webview),
                        "url": webview.url().map(|u| u.to_string()).unwrap_or_default(),
                    })
                })
                .collect();
            Ok(text(Value::Array(list)))
        }
        "browser_open" => open(app, &args).await.map(text),
        "browser_navigate" => {
            let webview = pick_tab(app, &args)?;
            let url = web_url(args.get("url").and_then(Value::as_str).unwrap_or_default())?;
            webview.navigate(url).map_err(|e| e.to_string())?;
            Ok(text(json!("navigating")))
        }
        "browser_read" => {
            let webview = pick_tab(app, &args)?;
            let page = evaluate(
                &webview,
                &READ_SCRIPT.replace("__MAX__", &MAX_TEXT.to_string()),
            )
            .await?;
            let controls = page
                .get("controls")
                .and_then(Value::as_array)
                .map(|list| {
                    list.iter()
                        .filter_map(Value::as_str)
                        .collect::<Vec<_>>()
                        .join("\n")
                })
                .unwrap_or_default();
            Ok(text(Value::String(format!(
                "Tab {}\nTitle: {}\nURL: {}\n\nControls (use `ref` with browser_click / browser_type):\n{}\n\nText:\n{}",
                tab_id(&webview),
                page.get("title")
                    .and_then(Value::as_str)
                    .unwrap_or_default(),
                page.get("url").and_then(Value::as_str).unwrap_or_default(),
                controls,
                page.get("text").and_then(Value::as_str).unwrap_or_default(),
            ))))
        }
        "browser_click" => {
            let webview = pick_tab(app, &args)?;
            click(&webview, &args).await.map(text)
        }
        "browser_type" => {
            let webview = pick_tab(app, &args)?;
            type_text(&webview, &args).await.map(text)
        }
        "browser_screenshot" => {
            let webview = pick_tab(app, &args)?;
            let data = capture(&webview).await?;
            Ok(vec![
                json!({ "type": "image", "data": data, "mimeType": "image/png" }),
            ])
        }
        _ => Err(format!("unknown tool {name}")),
    }
}

fn tool_list() -> Value {
    let tab = json!({ "type": "string", "description": "Tab id from browser_tabs or browser_open; optional when one tab is open." });
    let reference =
        json!({ "type": "integer", "description": "Control number from browser_read." });
    json!([
        { "name": "browser_tabs", "description": "List the Quewd app's open browser tabs.",
          "inputSchema": { "type": "object", "properties": {} } },
        { "name": "browser_open", "description": "Open a web page in a new browser tab inside the Quewd app, where the user can watch. Uses the app's browser profile, so sites the user signed into stay signed in.",
          "inputSchema": { "type": "object", "properties": { "url": { "type": "string" } }, "required": ["url"] } },
        { "name": "browser_navigate", "description": "Load a web page in a browser tab.",
          "inputSchema": { "type": "object", "properties": { "tab": tab, "url": { "type": "string" } }, "required": ["url"] } },
        { "name": "browser_read", "description": "Read a tab: title, URL, visible text, and numbered controls to click or type into.",
          "inputSchema": { "type": "object", "properties": { "tab": tab } } },
        { "name": "browser_click", "description": "Click a control from browser_read.",
          "inputSchema": { "type": "object", "properties": { "tab": tab, "ref": reference }, "required": ["ref"] } },
        { "name": "browser_type", "description": "Replace the text of a field from browser_read; `submit` presses Enter after.",
          "inputSchema": { "type": "object", "properties": { "tab": tab, "ref": reference, "text": { "type": "string" }, "submit": { "type": "boolean" } }, "required": ["ref", "text"] } },
        { "name": "browser_screenshot", "description": "A PNG of what a tab shows.",
          "inputSchema": { "type": "object", "properties": { "tab": tab } } }
    ])
}

/// Answers one JSON-RPC message; `None` for a notification.
pub async fn handle_rpc(app: &AppHandle<AppRuntime>, request: Value) -> Option<Value> {
    let id = request.get("id").cloned()?;
    let method = request
        .get("method")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let params = request.get("params").cloned().unwrap_or(Value::Null);
    let result = match method {
        "initialize" => Ok(json!({
            "protocolVersion": params.get("protocolVersion").cloned().unwrap_or(json!("2025-06-18")),
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "quewd-browser", "version": env!("CARGO_PKG_VERSION") },
            "instructions": "Drives the browser tabs inside the Quewd desktop app. Open a page with browser_open (the user sees it in a split), then browser_read to get numbered controls, then browser_click / browser_type with those numbers.",
        })),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tool_list() })),
        "tools/call" => {
            let name = params
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let args = params.get("arguments").cloned().unwrap_or(json!({}));
            Ok(match call_tool(app, name, args).await {
                Ok(content) => json!({ "content": content }),
                Err(error) => {
                    json!({ "content": [{ "type": "text", "text": error }], "isError": true })
                }
            })
        }
        _ => Err(json!({ "code": -32601, "message": "method not found" })),
    };
    Some(match result {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err(error) => json!({ "jsonrpc": "2.0", "id": id, "error": error }),
    })
}

/// What one HTTP request may do, decided before its body is read.
#[derive(Debug, PartialEq, Eq)]
pub enum Gate {
    Allowed,
    /// A browser page made the request (DNS rebinding, CSRF): refused.
    FromBrowserPage,
    WrongToken,
    NotFound,
    WrongMethod,
}

/// Admits only `POST /mcp` with the app's bearer token and no `Origin` (no
/// web page, inside or outside the app, can reach the tools).
pub fn gate(method: &str, path: &str, headers: &[(String, String)], token: &str) -> Gate {
    let header = |name: &str| {
        headers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    };
    if header("origin").is_some() {
        return Gate::FromBrowserPage;
    }
    if path.split('?').next() != Some("/mcp") {
        return Gate::NotFound;
    }
    if method != "POST" {
        return Gate::WrongMethod;
    }
    let presented = header("authorization")
        .and_then(|value| value.strip_prefix("Bearer "))
        .unwrap_or_default();
    // Compare every byte so the time taken says nothing about the token.
    let same = presented.len() == token.len()
        && presented
            .bytes()
            .zip(token.bytes())
            .fold(0u8, |acc, (a, b)| acc | (a ^ b))
            == 0;
    if same {
        Gate::Allowed
    } else {
        Gate::WrongToken
    }
}

async fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes()).await;
}

async fn serve_one(app: AppHandle<AppRuntime>, mut stream: TcpStream, token: Arc<str>) {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 8192];
    let header_end = loop {
        match stream.read(&mut chunk).await {
            Ok(0) | Err(_) => return,
            Ok(n) => buffer.extend_from_slice(&chunk[..n]),
        }
        if let Some(at) = buffer.windows(4).position(|w| w == b"\r\n\r\n") {
            break at;
        }
        if buffer.len() > MAX_REQUEST {
            return;
        }
    };
    let head = String::from_utf8_lossy(&buffer[..header_end]).to_string();
    let mut lines = head.split("\r\n");
    let mut start = lines.next().unwrap_or_default().split(' ');
    let (method, path) = (
        start.next().unwrap_or_default(),
        start.next().unwrap_or_default(),
    );
    let headers: Vec<(String, String)> = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(k, v)| (k.trim().to_string(), v.trim().to_string()))
        .collect();
    match gate(method, path, &headers, &token) {
        Gate::Allowed => {}
        Gate::FromBrowserPage => return respond(&mut stream, "403 Forbidden", "{}").await,
        Gate::WrongToken => return respond(&mut stream, "401 Unauthorized", "{}").await,
        Gate::NotFound => return respond(&mut stream, "404 Not Found", "{}").await,
        Gate::WrongMethod => return respond(&mut stream, "405 Method Not Allowed", "{}").await,
    }
    let length: usize = headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, v)| v.parse().ok())
        .unwrap_or(0);
    if length > MAX_REQUEST {
        return respond(&mut stream, "413 Payload Too Large", "{}").await;
    }
    let mut body = buffer[header_end + 4..].to_vec();
    while body.len() < length {
        match stream.read(&mut chunk).await {
            Ok(0) | Err(_) => return,
            Ok(n) => body.extend_from_slice(&chunk[..n]),
        }
    }
    let Ok(request) = serde_json::from_slice::<Value>(&body[..length]) else {
        return respond(&mut stream, "400 Bad Request", "{}").await;
    };
    let answer = match request {
        Value::Array(batch) => {
            let mut answers = Vec::new();
            for message in batch {
                if let Some(answer) = handle_rpc(&app, message).await {
                    answers.push(answer);
                }
            }
            (!answers.is_empty()).then(|| Value::Array(answers))
        }
        message => handle_rpc(&app, message).await,
    };
    match answer {
        Some(answer) => respond(&mut stream, "200 OK", &answer.to_string()).await,
        None => respond(&mut stream, "202 Accepted", "").await,
    }
}

fn new_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("system randomness");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Starts the MCP server and writes where to reach it (address and token) to
/// `browser-mcp.json`, readable only by this user.
pub fn start(app: &AppHandle<AppRuntime>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let listener = match TcpListener::bind(("127.0.0.1", PREFERRED_PORT)).await {
            Ok(listener) => listener,
            Err(_) => match TcpListener::bind(("127.0.0.1", 0)).await {
                Ok(listener) => listener,
                Err(error) => {
                    tracing::warn!(%error, "browser MCP server could not start");
                    return;
                }
            },
        };
        let Ok(address) = listener.local_addr() else {
            return;
        };
        let token: Arc<str> = new_token().into();
        if let Ok(dir) = app.path().app_local_data_dir() {
            let _ = std::fs::create_dir_all(&dir);
            let path = dir.join(CONFIG_FILE);
            let config = json!({
                "url": format!("http://{address}/mcp"),
                "token": token.as_ref(),
            });
            // Readable by this user only from the moment it exists.
            use std::io::Write;
            use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
            let written = std::fs::OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .mode(0o600)
                .open(&path)
                .and_then(|mut file| {
                    file.set_permissions(std::fs::Permissions::from_mode(0o600))?;
                    file.write_all(config.to_string().as_bytes())
                });
            if let Err(error) = written {
                tracing::warn!(%error, "browser MCP config not written");
            }
        }
        tracing::info!(%address, "browser MCP server listening");
        let slots = Arc::new(tokio::sync::Semaphore::new(MAX_CONNECTIONS));
        loop {
            let Ok(slot) = slots.clone().acquire_owned().await else {
                return;
            };
            let Ok((stream, _)) = listener.accept().await else {
                continue;
            };
            let request = serve_one(app.clone(), stream, token.clone());
            tauri::async_runtime::spawn(async move {
                let _ = tokio::time::timeout(REQUEST_TIMEOUT, request).await;
                drop(slot);
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    #[test]
    fn only_the_token_holder_reaches_the_tools() {
        let token = "abc123";
        let ok = headers(&[("Authorization", "Bearer abc123")]);
        assert_eq!(gate("POST", "/mcp", &ok, token), Gate::Allowed);
        assert_eq!(
            gate(
                "POST",
                "/mcp",
                &headers(&[("authorization", "Bearer abc124")]),
                token
            ),
            Gate::WrongToken
        );
        assert_eq!(gate("POST", "/mcp", &headers(&[]), token), Gate::WrongToken);
        assert_eq!(gate("GET", "/mcp", &ok, token), Gate::WrongMethod);
        assert_eq!(gate("POST", "/other", &ok, token), Gate::NotFound);
    }

    #[test]
    fn no_web_page_reaches_the_tools_even_with_the_token() {
        let from_page = headers(&[
            ("Authorization", "Bearer abc123"),
            ("Origin", "https://evil.example"),
        ]);
        assert_eq!(
            gate("POST", "/mcp", &from_page, "abc123"),
            Gate::FromBrowserPage
        );
    }

    #[test]
    fn web_urls_only() {
        assert!(web_url("https://example.com").is_ok());
        for url in ["file:///etc/passwd", "tauri://localhost", "javascript:1"] {
            assert!(web_url(url).is_err(), "{url}");
        }
    }

    #[test]
    fn tools_list_names_every_tool_it_answers() {
        let names: Vec<String> = tool_list()
            .as_array()
            .unwrap()
            .iter()
            .map(|tool| tool["name"].as_str().unwrap().to_string())
            .collect();
        assert_eq!(
            names,
            [
                "browser_tabs",
                "browser_open",
                "browser_navigate",
                "browser_read",
                "browser_click",
                "browser_type",
                "browser_screenshot"
            ]
        );
    }
}
