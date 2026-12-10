//! Hermes conversations, read through Hermes' own MCP server
//! (`hermes mcp-serve --tools`) over stdio, on this machine only.
//!
//! Only the read tools in [`READ_TOOLS`] can be called freely. A message is
//! sent only in two steps: [`Hermes::draft`] checks the conversation and holds
//! the text without sending anything, and [`Hermes::confirm`] sends that one
//! draft, once, within [`DRAFT_TTL`]. The app shows the draft and asks Eric
//! before it calls the second step.

use std::collections::HashMap;
use std::hash::{BuildHasher, Hasher};
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::Mutex;
use tokio::time::Instant;

use crate::clip;

/// The only Hermes tools the bridge may call.
pub const READ_TOOLS: [&str; 3] = ["conversations_list", "messages_read", "channels_list"];
/// The one sending tool, reachable only through [`Hermes::confirm`].
pub const SEND_TOOL: &str = "messages_send";
/// How long a draft waits for Eric's yes before it is dropped.
pub const DRAFT_TTL: Duration = Duration::from_secs(120);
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
    /// The tool is not one of [`READ_TOOLS`].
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
    /// The draft is unknown, already sent, or older than [`DRAFT_TTL`].
    #[error("draft gone")]
    DraftGone,
}

/// A message held for Eric's yes; nothing has been sent.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HermesDraft {
    /// Pass this to [`Hermes::confirm`] to send.
    pub id: String,
    /// Who it goes to, as the conversation list names them.
    pub to: String,
    /// Where it goes (`photon` = iMessage, `telegram`, ...).
    pub platform: String,
    /// Exactly what will be sent.
    pub text: String,
}

struct Pending {
    target: String,
    text: String,
    made: Instant,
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

    /// Call a read tool, or the send tool, and return its JSON answer.
    async fn call(&mut self, tool: &str, arguments: Value) -> Result<Value, HermesError> {
        if !READ_TOOLS.contains(&tool) && tool != SEND_TOOL {
            return Err(HermesError::NotAllowed(tool.to_owned()));
        }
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
    drafts: Mutex<HashMap<String, Pending>>,
}

impl Hermes {
    /// Reads through connections `spawn` opens.
    pub fn new(spawn: Arc<Spawn>) -> Self {
        Self {
            spawn,
            connection: Mutex::new(None),
            drafts: Mutex::new(HashMap::new()),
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
    /// Hold `text` for the conversation `key` and say exactly where it would
    /// go. Sends nothing.
    pub async fn draft(&self, key: &str, text: &str) -> Result<HermesDraft, HermesError> {
        if text.trim().is_empty() || text.chars().count() > SEND_LIMIT {
            return Err(HermesError::BadText);
        }
        let conversation = self
            .conversations()
            .await?
            .into_iter()
            .find(|c| c.key == key)
            .ok_or(HermesError::NotFound)?;
        // Keys are `agent:<profile>:<platform>:<chat type>:<chat id>`; Hermes
        // sends to `<platform>:<chat id>`, and only to a channel it lists.
        let chat = key.splitn(5, ':').nth(4).ok_or(HermesError::NoChannel)?;
        let target = format!("{}:{chat}", conversation.platform);
        let channels = self.call("channels_list", json!({})).await?;
        let listed = channels
            .get("channels")
            .and_then(Value::as_array)
            .is_some_and(|list| {
                list.iter()
                    .any(|c| c.get("target").and_then(Value::as_str) == Some(target.as_str()))
            });
        if !listed {
            return Err(HermesError::NoChannel);
        }
        let id = draft_id();
        let mut drafts = self.drafts.lock().await;
        drafts.retain(|_, pending| pending.made.elapsed() < DRAFT_TTL);
        drafts.insert(
            id.clone(),
            Pending {
                target,
                text: text.to_owned(),
                made: Instant::now(),
            },
        );
        Ok(HermesDraft {
            id,
            to: conversation.name,
            platform: conversation.platform,
            text: text.to_owned(),
        })
    }

    /// Send the draft `id`: once, and only within [`DRAFT_TTL`] of drafting.
    pub async fn confirm(&self, id: &str) -> Result<(), HermesError> {
        let pending = self
            .drafts
            .lock()
            .await
            .remove(id)
            .filter(|pending| pending.made.elapsed() < DRAFT_TTL)
            .ok_or(HermesError::DraftGone)?;
        self.invoke(
            SEND_TOOL,
            json!({"target": pending.target, "message": pending.text}),
        )
        .await
        .map(|_| ())
    }
}

/// A draft id no other page can guess.
fn draft_id() -> String {
    let random = |salt: u64| {
        let mut hasher = std::collections::hash_map::RandomState::new().build_hasher();
        hasher.write_u64(salt);
        hasher.write_u128(
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_nanos()),
        );
        hasher.finish()
    };
    format!("{:016x}{:016x}", random(1), random(2))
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
mod test;
