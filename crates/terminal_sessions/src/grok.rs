//! Grok's desktop agent sessions on this machine, read-only.
//!
//! Grok keeps one folder per session under
//! `~/.grok/agent-host-daemon/sessions/<id>/`: `meta.json` (title, dates,
//! folders) and `session.sqlite`, whose `cursorDiskKV` table holds each
//! message as a JSON blob, written in order. The database is read with the
//! system `sqlite3` in read-only, immutable mode, so nothing is written.

use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use serde_json::Value;

use crate::{Item, Page, ReadError, SessionSummary, Source, WORKING_WINDOW, clip, is_session_id};

/// Grok's sessions, relative to the home folder.
pub const SESSIONS_DIR: &str = ".grok/agent-host-daemon/sessions";
const TITLE_LIMIT: usize = 80;
const TEXT_LIMIT: usize = 20_000;
/// The macOS system sqlite3.
const SQLITE: &str = "/usr/bin/sqlite3";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Meta {
    session_id: String,
    #[serde(default)]
    updated_at_ms: u64,
    #[serde(default)]
    title: String,
    #[serde(default)]
    workspace_paths: Vec<String>,
}

/// Every Grok session under `home`.
pub fn sessions(home: &Path, now: SystemTime) -> Vec<SessionSummary> {
    let Ok(entries) = std::fs::read_dir(home.join(SESSIONS_DIR)) else {
        return Vec::new();
    };
    let now_ms = now
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0);
    entries
        .flatten()
        .filter_map(|entry| summary(&entry.path(), now_ms))
        .collect()
}

fn summary(dir: &Path, now_ms: u64) -> Option<SessionSummary> {
    let meta: Meta = serde_json::from_slice(&std::fs::read(dir.join("meta.json")).ok()?).ok()?;
    if !is_session_id(&meta.session_id) {
        return None;
    }
    let cwd = meta.workspace_paths.first().cloned().unwrap_or_default();
    let project = Path::new(&cwd)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default()
        .to_owned();
    let title = if meta.title.trim().is_empty() {
        "Grok session".to_owned()
    } else {
        clip(&meta.title, TITLE_LIMIT)
    };
    let window = u64::try_from(WORKING_WINDOW.as_millis()).unwrap_or(u64::MAX);
    Some(SessionSummary {
        source: Source::Grok,
        id: meta.session_id,
        title,
        project,
        cwd,
        started_in: "grok-app".to_owned(),
        last_activity_ms: meta.updated_at_ms,
        working: now_ms.saturating_sub(meta.updated_at_ms) <= window,
        alive: false,
        path: dir.join("session.sqlite"),
    })
}

/// The messages stored after row `offset`; `next_offset` is the last row read.
pub fn read_page(session: &SessionSummary, offset: u64) -> Result<Page, ReadError> {
    if !session.path.is_file() {
        return Err(ReadError::NotFound);
    }
    let uri = format!("file:{}?mode=ro&immutable=1", session.path.display());
    let query = format!(
        "select rowid, cast(value as text) as value from cursorDiskKV \
         where key like 'agentKv:blob:%' and rowid > {offset} order by rowid"
    );
    let output = std::process::Command::new(SQLITE)
        .args(["-readonly", "-json", &uri, &query])
        .output()?;
    if !output.status.success() {
        return Err(ReadError::Io(std::io::Error::other("sqlite3 could not read the session")));
    }
    let (items, last) = items_from_rows(&String::from_utf8_lossy(&output.stdout));
    Ok(Page {
        items,
        next_offset: last.unwrap_or(offset),
        reset: false,
    })
}

/// Rows (`[{rowid, value}]`, as `sqlite3 -json` prints them) to what was
/// said, and the last row id. System prompts and the machine context Grok
/// adds to the first message are left out.
pub(crate) fn items_from_rows(json: &str) -> (Vec<Item>, Option<u64>) {
    let rows: Vec<Value> = serde_json::from_str(json.trim()).unwrap_or_default();
    let mut items = Vec::new();
    let mut last = None;
    for row in rows {
        if let Some(id) = row.get("rowid").and_then(Value::as_u64) {
            last = Some(id);
        }
        let Some(message) = row
            .get("value")
            .and_then(Value::as_str)
            .and_then(|v| serde_json::from_str::<Value>(v).ok())
        else {
            continue;
        };
        let text = message_text(message.get("content"));
        if text.trim().is_empty() {
            continue;
        }
        match message.get("role").and_then(Value::as_str) {
            Some("user") => {
                if text.trim_start().starts_with("<user_info>") {
                    continue;
                }
                items.push(Item::User {
                    text: clip(&user_query(&text), TEXT_LIMIT),
                    at: None,
                });
            }
            Some("assistant") => items.push(Item::Assistant {
                text: clip(&text, TEXT_LIMIT),
                at: None,
            }),
            _ => {}
        }
    }
    (items, last)
}

fn message_text(content: Option<&Value>) -> String {
    match content {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Array(parts)) => parts
            .iter()
            .filter(|p| p.get("type").and_then(Value::as_str) == Some("text"))
            .filter_map(|p| p.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

/// The person's words inside `<user_query>`, else the whole text.
fn user_query(text: &str) -> String {
    let Some(start) = text.find("<user_query>") else {
        return text.trim().to_owned();
    };
    let rest = &text[start + "<user_query>".len()..];
    let end = rest.find("</user_query>").unwrap_or(rest.len());
    rest[..end].trim().to_owned()
}

#[cfg(test)]
mod test;
