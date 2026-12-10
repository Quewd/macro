//! Hermes conversations, read through Hermes' own MCP server
//! (`hermes mcp-serve --tools`) over stdio, on this machine only.
//!
//! The bridge's own lists use only the read tools in [`READ_TOOLS`]. Quewd
//! (the app, and its agents and bots) also gets the read-only tools in
//! [`TOOL_ROUTE_TOOLS`] through [`Hermes::tool`], and replies only through
//! [`Hermes::send`], which keeps the one-channel rule, the cap and the audit.
//! Who counts as Quewd is decided by the HTTP gate (`crate::auth`), never
//! here.

use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::Mutex;

use crate::clip;

/// The only Hermes tools the bridge may call.
pub const READ_TOOLS: [&str; 3] = ["conversations_list", "messages_read", "channels_list"];
/// The Hermes tools [`Hermes::tool`] may call: reads only. Sending goes
/// through [`Hermes::send`]; answering approvals, running skills and every
/// other tool are refused, so an agent talked into it cannot send as the
/// owner or approve something held for the owner's yes.
pub const TOOL_ROUTE_TOOLS: [&str; 5] = [
    "conversations_list",
    "messages_read",
    "channels_list",
    "events_poll",
    "web_search",
];
/// Hermes' sending tool.
pub const SEND_TOOL: &str = "messages_send";
/// Longest message the app may send.
pub const SEND_LIMIT: usize = 4000;
/// How long one tool call may take before the connection is dropped.
const CALL_TIMEOUT: Duration = Duration::from_secs(20);
/// Most conversations listed.
const CONVERSATION_LIMIT: u64 = 100;
/// Most recent messages read from one conversation.
const MESSAGE_LIMIT: u64 = 200;

/// Why a Hermes read failed.
#[derive(Debug, thiserror::Error)]
pub enum HermesError {
    /// The tool is not one the call may use.
    #[error("tool not allowed: {0}")]
    NotAllowed(String),
    /// No conversation has that key.
    #[error("no such conversation")]
    NotFound,
    /// Hermes could not be started or reached.
    #[error("hermes unavailable: {0}")]
    Unavailable(#[from] std::io::Error),
    /// Hermes answered something unexpected, or an error.
    #[error("hermes answered unexpectedly")]
    Protocol,
    /// The message is empty or longer than [`SEND_LIMIT`].
    #[error("message empty or too long")]
    BadText,
    /// Hermes has no channel to send this conversation's replies to.
    #[error("no channel for this conversation")]
    NoChannel,
    /// Not a tool name Hermes could have.
    #[error("bad tool name")]
    BadTool,
    /// Hermes lists more than one channel this conversation could mean.
    #[error("more than one channel for this conversation")]
    Ambiguous,
    /// The send was handed to Hermes but no answer came back: it may have
    /// gone out. Never retried, and the caller must not resend blindly.
    #[error("send outcome unknown")]
    Unknown,
}

/// Where a reply went.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sent {
    /// Hermes' exact target, `<platform>:<chat id>`.
    pub target: String,
    /// `dm` or `group`, as Hermes lists the channel.
    pub chat_type: String,
}

/// One Hermes conversation.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HermesConversation {
    /// Hermes' key for the conversation, needed to read it.
    pub key: String,
    /// Where it happens (`tui`, `telegram`, `photon`, ...).
    pub platform: String,
    /// Who or what it is with.
    pub name: String,
    /// When it last changed, as Hermes reports it.
    pub updated_at: Option<String>,
}

/// One message in a Hermes conversation, secrets masked.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HermesMessage {
    /// `user`, `assistant` or another role Hermes reports.
    pub role: String,
    /// The message text.
    pub text: String,
    /// When it was sent, as Hermes reports it.
    pub at: Option<String>,
}

type Reader = BufReader<Box<dyn AsyncRead + Unpin + Send>>;
type Writer = Box<dyn AsyncWrite + Unpin + Send>;

/// An open MCP stdio session.
pub struct Connection {
    reader: Reader,
    writer: Writer,
    next_id: u64,
    _child: Option<tokio::process::Child>,
}

impl Connection {
    /// A session over any byte streams (a child's stdio, or a test pipe).
    pub fn new(
        reader: Box<dyn AsyncRead + Unpin + Send>,
        writer: Writer,
        child: Option<tokio::process::Child>,
    ) -> Self {
        Self {
            reader: BufReader::new(reader),
            writer,
            next_id: 1,
            _child: child,
        }
    }

    async fn send(&mut self, message: &Value) -> Result<(), HermesError> {
        let mut line = serde_json::to_vec(message).map_err(|_| HermesError::Protocol)?;
        line.push(b'\n');
        self.writer.write_all(&line).await?;
        self.writer.flush().await?;
        Ok(())
    }

    async fn request(&mut self, method: &str, params: Value) -> Result<Value, HermesError> {
        let id = self.next_id;
        self.next_id += 1;
        self.send(&json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}))
            .await?;
        let mut line = String::new();
        loop {
            line.clear();
            if self.reader.read_line(&mut line).await? == 0 {
                return Err(HermesError::Protocol);
            }
            let Ok(message) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if message.get("id").and_then(Value::as_u64) != Some(id) {
                continue;
            }
            return message.get("result").cloned().ok_or(HermesError::Protocol);
        }
    }

    async fn initialize(&mut self) -> Result<(), HermesError> {
        self.request(
            "initialize",
            json!({
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "quewd-session-bridge", "version": "0.1.0"}
            }),
        )
        .await?;
        self.send(&json!({"jsonrpc": "2.0", "method": "notifications/initialized"}))
            .await
    }

    /// Call a tool and return its JSON answer.
    async fn call(&mut self, tool: &str, arguments: Value) -> Result<Value, HermesError> {
        let result = self
            .request("tools/call", json!({"name": tool, "arguments": arguments}))
            .await?;
        if result.get("isError").and_then(Value::as_bool) == Some(true) {
            return Err(HermesError::Protocol);
        }
        let text = result
            .get("content")
            .and_then(Value::as_array)
            .and_then(|parts| parts.iter().find_map(|p| p.get("text")?.as_str()))
            .ok_or(HermesError::Protocol)?;
        // Hermes wraps its JSON answer as {"result": "<json>"} or sends it bare.
        let outer: Value = serde_json::from_str(text).map_err(|_| HermesError::Protocol)?;
        match outer.get("result").and_then(Value::as_str) {
            Some(inner) => serde_json::from_str(inner).map_err(|_| HermesError::Protocol),
            None => Ok(outer),
        }
    }
}

type Spawn = dyn Fn() -> std::io::Result<Connection> + Send + Sync;

/// Reads Hermes conversations, starting its MCP server on first use and
/// reusing it until it fails.
pub struct Hermes {
    spawn: Arc<Spawn>,
    connection: Mutex<Option<Connection>>,
}

impl Hermes {
    /// Reads through connections `spawn` opens.
    pub fn new(spawn: Arc<Spawn>) -> Self {
        Self {
            spawn,
            connection: Mutex::new(None),
        }
    }

    /// Runs `hermes mcp-serve --tools` from `PATH` (or `~/.local/bin`).
    pub fn local(home: std::path::PathBuf) -> Self {
        Self::new(Arc::new(move || {
            let installed = home.join(".local/bin/hermes");
            let program = if installed.exists() {
                installed
            } else {
                std::path::PathBuf::from("hermes")
            };
            let mut child = tokio::process::Command::new(program)
                .args(["mcp-serve", "--tools"])
                .stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::null())
                .kill_on_drop(true)
                .spawn()?;
            let stdin = child
                .stdin
                .take()
                .ok_or_else(|| std::io::Error::other("no stdin"))?;
            let stdout = child
                .stdout
                .take()
                .ok_or_else(|| std::io::Error::other("no stdout"))?;
            Ok(Connection::new(
                Box::new(stdout),
                Box::new(stdin),
                Some(child),
            ))
        }))
    }

    /// Call a read tool. Sending is not possible here.
    async fn call(&self, tool: &str, arguments: Value) -> Result<Value, HermesError> {
        if !READ_TOOLS.contains(&tool) {
            return Err(HermesError::NotAllowed(tool.to_owned()));
        }
        self.invoke(tool, arguments).await
    }

    async fn invoke(&self, tool: &str, arguments: Value) -> Result<Value, HermesError> {
        let mut slot = self.connection.lock().await;
        if slot.is_none() {
            let mut fresh = (self.spawn)()?;
            tokio::time::timeout(CALL_TIMEOUT, fresh.initialize())
                .await
                .map_err(|_| HermesError::Protocol)??;
            *slot = Some(fresh);
        }
        let Some(connection) = slot.as_mut() else {
            return Err(HermesError::Protocol);
        };
        let answer = tokio::time::timeout(CALL_TIMEOUT, connection.call(tool, arguments))
            .await
            .map_err(|_| HermesError::Protocol)
            .and_then(|r| r);
        if answer.is_err() {
            // A broken or slow server is restarted on the next read.
            *slot = None;
        }
        answer
    }

    /// Hermes' conversations, most recent first as Hermes lists them.
    pub async fn conversations(&self) -> Result<Vec<HermesConversation>, HermesError> {
        let answer = self
            .call("conversations_list", json!({"limit": CONVERSATION_LIMIT}))
            .await?;
        let list = answer
            .get("conversations")
            .and_then(Value::as_array)
            .ok_or(HermesError::Protocol)?;
        Ok(list.iter().filter_map(conversation).collect())
    }

    /// The recent messages of one conversation. The key must be one Hermes
    /// lists right now; anything else is refused without asking Hermes.
    pub async fn messages(&self, key: &str) -> Result<Vec<HermesMessage>, HermesError> {
        if !self.conversations().await?.iter().any(|c| c.key == key) {
            return Err(HermesError::NotFound);
        }
        let answer = self
            .call(
                "messages_read",
                json!({"session_key": key, "limit": MESSAGE_LIMIT}),
            )
            .await?;
        let list = answer
            .get("messages")
            .and_then(Value::as_array)
            .ok_or(HermesError::Protocol)?;
        Ok(list.iter().filter_map(message).collect())
    }
}

impl Hermes {
    /// A read-only Hermes tool from [`TOOL_ROUTE_TOOLS`], by name, with
    /// Hermes' own arguments. For Quewd only: the HTTP gate has already
    /// checked the caller. Any other tool is refused without asking Hermes.
    pub async fn tool(&self, name: &str, arguments: Value) -> Result<Value, HermesError> {
        let valid = !name.is_empty()
            && name.len() <= 64
            && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_');
        if !valid {
            return Err(HermesError::BadTool);
        }
        if !TOOL_ROUTE_TOOLS.contains(&name) {
            return Err(HermesError::NotAllowed(name.to_owned()));
        }
        self.invoke(name, arguments).await
    }

    /// Reply in the conversation `key`. Only to the one channel Hermes lists
    /// for it (same platform, chat id and chat type). A send Hermes took but
    /// did not answer is [`HermesError::Unknown`], never "failed".
    pub async fn send(&self, key: &str, text: &str) -> Result<Sent, HermesError> {
        if text.trim().is_empty() || text.chars().count() > SEND_LIMIT {
            return Err(HermesError::BadText);
        }
        let conversation = self
            .conversations()
            .await?
            .into_iter()
            .find(|c| c.key == key)
            .ok_or(HermesError::NotFound)?;
        let sent = self.channel(key, &conversation.platform).await?;
        match self
            .invoke(SEND_TOOL, json!({"target": sent.target, "message": text}))
            .await
        {
            Ok(_) => Ok(sent),
            // Hermes could not even start: nothing went out.
            Err(error @ HermesError::Unavailable(_)) => Err(error),
            Err(_) => Err(HermesError::Unknown),
        }
    }

    /// Keys are `agent:<profile>:<platform>:<chat type>:<chat id>`. The
    /// target is the one channel Hermes lists with that platform, chat id
    /// and chat type; none or several is an error, never a guess.
    async fn channel(&self, key: &str, platform: &str) -> Result<Sent, HermesError> {
        let mut parts = key.splitn(5, ':').skip(3);
        let (Some(chat_type), Some(chat)) = (parts.next(), parts.next()) else {
            return Err(HermesError::NoChannel);
        };
        let target = format!("{platform}:{chat}");
        let channels = self.call("channels_list", json!({})).await?;
        let matches: Vec<&Value> = channels
            .get("channels")
            .and_then(Value::as_array)
            .map(|list| {
                list.iter()
                    .filter(|c| {
                        c.get("target").and_then(Value::as_str) == Some(target.as_str())
                            && c.get("chat_type").and_then(Value::as_str) == Some(chat_type)
                    })
                    .collect()
            })
            .unwrap_or_default();
        match matches.as_slice() {
            [_] => Ok(Sent {
                target,
                chat_type: chat_type.to_owned(),
            }),
            [] => Err(HermesError::NoChannel),
            _ => Err(HermesError::Ambiguous),
        }
    }
}

fn text_of(value: &Value, field: &str) -> Option<String> {
    value
        .get(field)
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .map(str::to_owned)
}

fn conversation(value: &Value) -> Option<HermesConversation> {
    let key = text_of(value, "session_key")?;
    let platform = text_of(value, "platform").unwrap_or_else(|| "hermes".to_owned());
    // iMessage bridges report a raw handle (`any;-;+1555...`) as the display
    // name; the user name reads better there.
    let name = text_of(value, "display_name")
        .filter(|name| !name.contains(';'))
        .or_else(|| text_of(value, "user_name"))
        .or_else(|| text_of(value, "chat_name"))
        .unwrap_or_else(|| platform.clone());
    Some(HermesConversation {
        key,
        name: clip(&name, crate::TITLE_LIMIT),
        platform,
        updated_at: text_of(value, "updated_at"),
    })
}

fn message(value: &Value) -> Option<HermesMessage> {
    let text = match value.get("content") {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Array(parts)) => parts
            .iter()
            .filter_map(|p| p.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => return None,
    };
    if text.trim().is_empty() {
        return None;
    }
    Some(HermesMessage {
        role: text_of(value, "role").unwrap_or_else(|| "assistant".to_owned()),
        text: clip(&text, crate::TEXT_LIMIT),
        at: text_of(value, "timestamp"),
    })
}

#[cfg(test)]
pub(crate) mod test;
