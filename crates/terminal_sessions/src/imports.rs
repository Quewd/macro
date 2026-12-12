//! Chats from cloud assistants that keep nothing on this Mac (ChatGPT and
//! its Atlas assistant, claude.ai, grok.com), read from their official data
//! exports: `quewd-session-bridge import <export.zip | conversations.json>`.
//!
//! Each conversation is stored as one small JSON file under
//! `~/.quewd-desktop/imported/<source>/<id>.json` and then listed and read
//! like any other session. Importing a newer export replaces what an older
//! one wrote.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{Item, Page, ReadError, SessionSummary, Source, WORKING_WINDOW, clip, is_session_id};

const IMPORTED_DIR: &str = ".quewd-desktop/imported";
const TITLE_LIMIT: usize = 80;
const TEXT_LIMIT: usize = 20_000;
const UNZIP: &str = "/usr/bin/unzip";

/// What an import wrote.
#[derive(Debug, PartialEq, Eq)]
pub struct Imported {
    /// The assistant the export came from.
    pub source: Source,
    /// Conversations written.
    pub conversations: usize,
}

/// Why an export could not be imported.
#[derive(Debug, thiserror::Error)]
pub enum ImportError {
    /// The file is not an export this reads.
    #[error("not a ChatGPT, claude.ai or Grok export")]
    UnknownFormat,
    /// Reading or writing failed.
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stored {
    id: String,
    title: String,
    updated_ms: u64,
    messages: Vec<StoredMessage>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredMessage {
    user: bool,
    text: String,
    at_ms: Option<u64>,
}

fn segment(source: Source) -> Option<&'static str> {
    match source {
        Source::ChatGpt => Some("chatgpt"),
        Source::ClaudeAi => Some("claude-ai"),
        Source::GrokChat => Some("grok-chat"),
        Source::ClaudeCode | Source::Codex | Source::Grok => None,
    }
}

const SOURCES: [Source; 3] = [Source::ChatGpt, Source::ClaudeAi, Source::GrokChat];

/// Imports an export: a zip (its JSON files are tried in turn) or the
/// conversations JSON itself.
pub fn import_file(home: &Path, path: &Path) -> Result<Vec<Imported>, ImportError> {
    let is_zip = path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"));
    if !is_zip {
        return Ok(vec![import_json(home, &std::fs::read(path)?)?]);
    }
    let listing = Command::new(UNZIP).arg("-Z1").arg(path).output()?;
    let names = String::from_utf8_lossy(&listing.stdout).into_owned();
    let mut done = Vec::new();
    for name in names.lines().filter(|n| n.ends_with(".json")) {
        let bytes = Command::new(UNZIP)
            .arg("-p")
            .arg(path)
            .arg(name)
            .output()?
            .stdout;
        if let Ok(imported) = import_json(home, &bytes) {
            done.push(imported);
        }
    }
    if done.is_empty() {
        return Err(ImportError::UnknownFormat);
    }
    Ok(done)
}

/// Imports one conversations JSON, whichever assistant wrote it.
pub fn import_json(home: &Path, bytes: &[u8]) -> Result<Imported, ImportError> {
    let value: Value = serde_json::from_slice(bytes).map_err(|_| ImportError::UnknownFormat)?;
    let (source, conversations) =
        if let Some(list) = value.get("conversations").and_then(Value::as_array) {
            (
                Source::GrokChat,
                list.iter()
                    .filter_map(grok_conversation)
                    .collect::<Vec<_>>(),
            )
        } else if let Some(list) = value.as_array() {
            match list.first() {
                Some(first) if first.get("mapping").is_some() => (
                    Source::ChatGpt,
                    list.iter().filter_map(chatgpt_conversation).collect(),
                ),
                Some(first) if first.get("chat_messages").is_some() => (
                    Source::ClaudeAi,
                    list.iter().filter_map(claude_conversation).collect(),
                ),
                _ => return Err(ImportError::UnknownFormat),
            }
        } else {
            return Err(ImportError::UnknownFormat);
        };
    let dir = folder(home, source).ok_or(ImportError::UnknownFormat)?;
    std::fs::create_dir_all(&dir)?;
    let mut written = 0;
    for conversation in conversations {
        // Ids come from the file; only plain ids become file names.
        if !is_session_id(&conversation.id) {
            continue;
        }
        let path = dir.join(format!("{}.json", conversation.id));
        let tmp = dir.join(format!(".{}.tmp", conversation.id));
        std::fs::write(
            &tmp,
            serde_json::to_vec(&conversation).map_err(std::io::Error::other)?,
        )?;
        std::fs::rename(&tmp, &path)?;
        written += 1;
    }
    Ok(Imported {
        source,
        conversations: written,
    })
}

fn folder(home: &Path, source: Source) -> Option<PathBuf> {
    Some(home.join(IMPORTED_DIR).join(segment(source)?))
}

fn seconds_ms(value: Option<&Value>) -> Option<u64> {
    let seconds = value?.as_f64()?;
    (seconds >= 0.0).then_some((seconds * 1000.0) as u64)
}

fn iso_ms(value: Option<&Value>) -> Option<u64> {
    let text = value?.as_str()?;
    let parsed = chrono_like(text)?;
    Some(parsed)
}

/// Milliseconds since the epoch of an RFC 3339 time, without a date crate:
/// `YYYY-MM-DDTHH:MM:SS[.fff…]Z`.
fn chrono_like(text: &str) -> Option<u64> {
    let digits = |s: &str| s.parse::<u64>().ok();
    let year = digits(text.get(0..4)?)?;
    let month = digits(text.get(5..7)?)?;
    let day = digits(text.get(8..10)?)?;
    let hour = digits(text.get(11..13)?)?;
    let minute = digits(text.get(14..16)?)?;
    let second = digits(text.get(17..19)?)?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    // Days from 1970-01-01 (civil calendar, Howard Hinnant's algorithm).
    let (y, m) = if month <= 2 {
        (year - 1, month + 9)
    } else {
        (year, month - 3)
    };
    let era = y / 400;
    let yoe = y - era * 400;
    let doy = (153 * m + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = (era * 146_097 + doe).checked_sub(719_468)?;
    Some(((days * 24 + hour) * 60 + minute) * 60_000 + second * 1000)
}

fn grok_time(value: Option<&Value>) -> Option<u64> {
    let value = value?;
    value
        .pointer("/$date/$numberLong")
        .and_then(Value::as_str)
        .and_then(|s| s.parse().ok())
        .or_else(|| iso_ms(Some(value)))
        .or_else(|| value.as_u64())
}

fn chatgpt_conversation(value: &Value) -> Option<Stored> {
    let mapping = value.get("mapping")?.as_object()?;
    // The kept branch runs from the current node up to the root.
    let mut chain = Vec::new();
    let mut node = value.get("current_node").and_then(Value::as_str);
    while let Some(id) = node {
        let entry = mapping.get(id)?;
        chain.push(entry);
        node = entry.get("parent").and_then(Value::as_str);
        if chain.len() > mapping.len() {
            break;
        }
    }
    chain.reverse();
    let messages = chain
        .iter()
        .filter_map(|entry| {
            let message = entry.get("message")?;
            let role = message.pointer("/author/role")?.as_str()?;
            let parts = message.pointer("/content/parts")?.as_array()?;
            let text = parts
                .iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join("\n");
            (matches!(role, "user" | "assistant") && !text.trim().is_empty()).then(|| {
                StoredMessage {
                    user: role == "user",
                    text,
                    at_ms: seconds_ms(message.get("create_time")),
                }
            })
        })
        .collect();
    Some(Stored {
        id: value.get("id")?.as_str()?.to_owned(),
        title: value
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        updated_ms: seconds_ms(value.get("update_time"))
            .or_else(|| seconds_ms(value.get("create_time")))
            .unwrap_or(0),
        messages,
    })
}

fn claude_conversation(value: &Value) -> Option<Stored> {
    let messages = value
        .get("chat_messages")?
        .as_array()?
        .iter()
        .filter_map(|message| {
            let sender = message.get("sender")?.as_str()?;
            let mut text = message
                .get("text")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned();
            if text.trim().is_empty() {
                text = message
                    .get("content")
                    .and_then(Value::as_array)
                    .map(|parts| {
                        parts
                            .iter()
                            .filter(|p| p.get("type").and_then(Value::as_str) == Some("text"))
                            .filter_map(|p| p.get("text").and_then(Value::as_str))
                            .collect::<Vec<_>>()
                            .join("\n")
                    })
                    .unwrap_or_default();
            }
            (!text.trim().is_empty()).then(|| StoredMessage {
                user: sender == "human",
                text,
                at_ms: iso_ms(message.get("created_at")),
            })
        })
        .collect();
    Some(Stored {
        id: value.get("uuid")?.as_str()?.to_owned(),
        title: value
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        updated_ms: iso_ms(value.get("updated_at"))
            .or_else(|| iso_ms(value.get("created_at")))
            .unwrap_or(0),
        messages,
    })
}

fn grok_conversation(value: &Value) -> Option<Stored> {
    let conversation = value.get("conversation")?;
    let messages = value
        .get("responses")
        .and_then(Value::as_array)
        .map(|responses| {
            responses
                .iter()
                .filter_map(|r| {
                    let response = r.get("response").unwrap_or(r);
                    let text = response.get("message")?.as_str()?.to_owned();
                    let sender = response.get("sender")?.as_str()?;
                    (!text.trim().is_empty()).then(|| StoredMessage {
                        user: sender.eq_ignore_ascii_case("human")
                            || sender.eq_ignore_ascii_case("user"),
                        text,
                        at_ms: grok_time(response.get("create_time")),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Some(Stored {
        id: conversation.get("id")?.as_str()?.to_owned(),
        title: conversation
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        updated_ms: grok_time(conversation.get("modify_time"))
            .or_else(|| grok_time(conversation.get("create_time")))
            .unwrap_or(0),
        messages,
    })
}

fn read(path: &Path) -> Option<Stored> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

fn label(source: Source) -> &'static str {
    match source {
        Source::ChatGpt => "ChatGPT",
        Source::ClaudeAi => "Claude",
        _ => "Grok",
    }
}

/// Every imported conversation.
pub fn sessions(home: &Path, now: SystemTime) -> Vec<SessionSummary> {
    let now_ms = now
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0);
    let window = u64::try_from(WORKING_WINDOW.as_millis()).unwrap_or(u64::MAX);
    let mut out = Vec::new();
    for source in SOURCES {
        let (Some(dir), Some(started_in)) = (folder(home, source), segment(source)) else {
            continue;
        };
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            let Some(stored) = read(&path) else { continue };
            if !is_session_id(&stored.id) {
                continue;
            }
            let title = if stored.title.trim().is_empty() {
                stored
                    .messages
                    .iter()
                    .find(|m| m.user)
                    .map(|m| clip(&m.text, TITLE_LIMIT))
                    .unwrap_or_else(|| format!("{} chat", label(source)))
            } else {
                clip(&stored.title, TITLE_LIMIT)
            };
            out.push(SessionSummary {
                source,
                id: stored.id,
                title,
                project: label(source).to_owned(),
                cwd: String::new(),
                started_in: started_in.to_owned(),
                last_activity_ms: stored.updated_ms,
                working: now_ms.saturating_sub(stored.updated_ms) <= window,
                alive: false,
                path,
            });
        }
    }
    out
}

/// An imported conversation's messages from index `offset` on.
pub fn read_page(session: &SessionSummary, offset: u64) -> Result<Page, ReadError> {
    let stored = std::fs::read(&session.path).map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => ReadError::NotFound,
        _ => ReadError::Io(error),
    })?;
    let stored: Stored = serde_json::from_slice(&stored).map_err(|_| ReadError::NotFound)?;
    let total = u64::try_from(stored.messages.len()).unwrap_or(u64::MAX);
    let reset = offset > total;
    let start = if reset {
        0
    } else {
        usize::try_from(offset).unwrap_or(usize::MAX)
    };
    let items = stored
        .messages
        .into_iter()
        .skip(start)
        .map(|m| {
            let text = clip(&m.text, TEXT_LIMIT);
            let at = m.at_ms.map(|ms| ms.to_string());
            if m.user {
                Item::User { text, at }
            } else {
                Item::Assistant { text, at }
            }
        })
        .collect();
    Ok(Page {
        items,
        next_offset: total,
        reset,
    })
}

#[cfg(test)]
mod test;
