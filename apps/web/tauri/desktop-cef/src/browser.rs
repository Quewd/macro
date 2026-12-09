//! The in-app browser: Chromium views the web UI lays over a browser split.
//!
//! Each browser tab is a child webview of the main window, labelled
//! `quewd-browser-<id>`. Its pages are the open web: the navigation plugin
//! (`navigation_plugin::MacroNavigationPlugin::browser_navigation`) lets it load
//! http(s) pages and nothing that is the app, and Tauri checks every remote
//! origin against the ACL, so no page it shows can call the app's commands.
//!
//! All tabs share one persistent Chromium profile under the app's local data
//! directory, so cookies (and with them sign-ins) survive restarts. Nothing
//! here reads, stores, or logs what is typed into a page.

use app_lib::AppRuntime;
use navigation_plugin::BROWSER_WEBVIEW_PREFIX;
use serde::Serialize;
use tauri::{
    AppHandle, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, Rect, Url, Webview,
    WebviewUrl,
    webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder},
};

/// Runs in each tab before the page: see the script's header.
const GUARD_SCRIPT: &str = include_str!("browser_guard.js");
/// The window browser tabs live in, and the only webview that may drive them.
const MAIN: &str = "main";
/// The event the web UI follows a tab's page with.
const STATE_EVENT: &str = "quewd-browser://state";
/// The profile directory, under the app's local data directory.
const PROFILE_DIR: &str = "browser-profile";

type CommandResult<T = ()> = Result<T, String>;

/// What the address bar and history buttons show for one tab.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PageState {
    id: String,
    url: String,
    /// Sent only when it changed.
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    /// Sent only by page loads.
    #[serde(skip_serializing_if = "Option::is_none")]
    loading: Option<bool>,
    can_go_back: bool,
    can_go_forward: bool,
}

/// A tab id from the web UI: short, and only letters, digits and dashes, so
/// it can never name another webview.
fn browser_label(id: &str) -> CommandResult<String> {
    let valid = !id.is_empty()
        && id.len() <= 64
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if !valid {
        return Err("invalid browser id".into());
    }
    Ok(format!("{BROWSER_WEBVIEW_PREFIX}{id}"))
}

fn tab_id(webview: &Webview<AppRuntime>) -> String {
    webview
        .label()
        .strip_prefix(BROWSER_WEBVIEW_PREFIX)
        .unwrap_or_default()
        .to_string()
}

/// Only the app's own webview drives browser tabs.
fn require_app(caller: &Webview<AppRuntime>) -> CommandResult {
    if caller.label() == MAIN {
        Ok(())
    } else {
        Err("only the app may drive its browser".into())
    }
}

fn web_url(url: &str) -> CommandResult<Url> {
    let url = Url::parse(url).map_err(|_| "invalid url".to_string())?;
    if matches!(url.scheme(), "http" | "https") {
        Ok(url)
    } else {
        Err("only web pages open in the browser".into())
    }
}

fn bounds(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect {
        position: LogicalPosition::new(x, y).into(),
        size: LogicalSize::new(width.max(1.0), height.max(1.0)).into(),
    }
}

fn tab(app: &AppHandle<AppRuntime>, id: &str) -> CommandResult<Webview<AppRuntime>> {
    app.get_webview(&browser_label(id)?)
        .ok_or_else(|| "no such browser".to_string())
}

/// Tells the web UI what `webview` shows now.
///
/// Page callbacks run on the main thread, and reading a webview's address or
/// history waits for the main thread: read them from a task instead, or the
/// app freezes.
fn report(webview: &Webview<AppRuntime>, loading: Option<bool>, title: Option<String>) {
    let webview = webview.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = PageState {
            id: tab_id(&webview),
            url: webview.url().map(|url| url.to_string()).unwrap_or_default(),
            title,
            loading,
            can_go_back: webview.can_go_back().unwrap_or(false),
            can_go_forward: webview.can_go_forward().unwrap_or(false),
        };
        let _ = webview
            .app_handle()
            .emit_to(EventTarget::webview(MAIN), STATE_EVENT, state);
    });
}

/// Closes every tab when the app's own page starts loading (a reload, or an
/// update applied): the splits that placed them are gone, and a native view
/// left behind would cover the new page.
pub fn close_tabs_on_reload() -> tauri::plugin::TauriPlugin<AppRuntime> {
    tauri::plugin::Builder::new("quewd-browser")
        .on_page_load(|webview, payload| {
            if webview.label() != MAIN || payload.event() != PageLoadEvent::Started {
                return;
            }
            // Only the tabs open now: ones the new page opens stay.
            let tabs: Vec<_> = webview
                .app_handle()
                .webviews()
                .into_iter()
                .filter(|(label, _)| navigation_plugin::is_browser_webview(label))
                .map(|(_, tab)| tab)
                .collect();
            // Closed off the main thread, which this callback is on.
            tauri::async_runtime::spawn_blocking(move || {
                for tab in tabs {
                    let _ = tab.close();
                }
            });
        })
        .build()
}

#[tauri::command]
pub fn quewd_browser_available() -> bool {
    true
}

/// Opens tab `id` on `url` over the given bounds, or shows it there if it is
/// already open.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn quewd_browser_open(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
    id: String,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> CommandResult {
    require_app(&caller)?;
    let label = browser_label(&id)?;
    let url = web_url(&url)?;
    if let Some(existing) = app.get_webview(&label) {
        existing
            .set_bounds(bounds(x, y, width, height))
            .map_err(|e| e.to_string())?;
        return existing.show().map_err(|e| e.to_string());
    }

    let window = app
        .get_window(MAIN)
        .ok_or_else(|| "no main window".to_string())?;
    let profile = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join(PROFILE_DIR);

    let builder = WebviewBuilder::new(&label, WebviewUrl::External(url))
        .data_directory(profile)
        // Tauri's IPC scripts reach every webview; this keeps their invoke
        // key and the IPC protocol away from the page (tests/browser_guard.test.mjs).
        .initialization_script(GUARD_SCRIPT)
        .on_page_load(|webview, payload| {
            report(
                &webview,
                Some(matches!(payload.event(), PageLoadEvent::Started)),
                None,
            );
        })
        .on_document_title_changed(|webview, title| report(&webview, None, Some(title)));
    // Links that ask for a new window open in the same tab, like a pinned
    // tab: the browser split shows one page at a time.
    let opener = app.clone();
    let opener_label = label.clone();
    let builder = builder.on_new_window(move |url, _features| {
        if matches!(url.scheme(), "http" | "https")
            && let Some(webview) = opener.get_webview(&opener_label)
        {
            // Off the main thread, which this callback is on.
            tauri::async_runtime::spawn_blocking(move || {
                let _ = webview.navigate(url);
            });
        }
        NewWindowResponse::Deny
    });

    let webview = window
        .add_child(
            builder,
            LogicalPosition::new(x, y),
            LogicalSize::new(width.max(1.0), height.max(1.0)),
        )
        .map_err(|e| e.to_string())?;
    crate::browser_agent::observe(&webview);
    Ok(())
}

/// Moves tab `id` over the given bounds, or hides it.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn quewd_browser_place(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
    id: String,
    visible: bool,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> CommandResult {
    require_app(&caller)?;
    let webview = tab(&app, &id)?;
    if !visible {
        return webview.hide().map_err(|e| e.to_string());
    }
    webview
        .set_bounds(bounds(x, y, width, height))
        .map_err(|e| e.to_string())?;
    webview.show().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn quewd_browser_navigate(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
    id: String,
    url: String,
) -> CommandResult {
    require_app(&caller)?;
    tab(&app, &id)?
        .navigate(web_url(&url)?)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn quewd_browser_action(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
    id: String,
    action: String,
) -> CommandResult {
    require_app(&caller)?;
    let webview = tab(&app, &id)?;
    let done = match action.as_str() {
        "back" => webview.go_back(),
        "forward" => webview.go_forward(),
        "reload" => webview.reload(),
        "stop" => webview.eval("window.stop()"),
        _ => return Err("unknown browser action".into()),
    };
    done.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn quewd_browser_close(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
    id: String,
) -> CommandResult {
    require_app(&caller)?;
    match app.get_webview(&browser_label(&id)?) {
        Some(webview) => webview.close().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

/// The command names [`commands`] answers.
pub const COMMANDS: &[&str] = &[
    "quewd_browser_available",
    "quewd_browser_open",
    "quewd_browser_place",
    "quewd_browser_navigate",
    "quewd_browser_action",
    "quewd_browser_close",
    "quewd_browser_capture",
];

/// A PNG of what tab `id` shows now, base64-encoded.
#[tauri::command]
pub async fn quewd_browser_capture(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
    id: String,
) -> CommandResult<String> {
    require_app(&caller)?;
    let webview = tab(&app, &id)?;
    crate::browser_agent::capture(&webview).await
}

/// The browser's commands, for `app_lib::run_with_extensions`.
pub fn commands() -> app_lib::ExtraCommands {
    app_lib::ExtraCommands {
        names: COMMANDS,
        handler: Box::new(tauri::generate_handler![
            quewd_browser_available,
            quewd_browser_open,
            quewd_browser_place,
            quewd_browser_navigate,
            quewd_browser_action,
            quewd_browser_close,
            quewd_browser_capture,
        ]),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tab_id_names_only_a_browser_webview() {
        assert_eq!(browser_label("3f2a-b9").unwrap(), "quewd-browser-3f2a-b9");
        for id in ["", "../main", "main window", "a/b", &"x".repeat(65)] {
            assert!(browser_label(id).is_err(), "{id}");
        }
    }

    #[test]
    fn only_web_pages_open() {
        assert!(web_url("https://example.com").is_ok());
        assert!(web_url("http://example.com").is_ok());
        for url in [
            "file:///etc/passwd",
            "tauri://localhost",
            "javascript:1",
            "nope",
        ] {
            assert!(web_url(url).is_err(), "{url}");
        }
    }
}
