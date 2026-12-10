//! Every reply the bridge sends, written down, and a cap on how many.
//!
//! Agents may reply without a person's click, so each attempt is appended to
//! an audit log under the bridge's home (`AUDIT_FILE`): when, which Quewd
//! user and which agent, the conversation, the exact target, a SHA-256 of the
//! text (never the text) and the outcome. Eric reads it in the app
//! (`GET /hermes/sends`) or in the file.

use std::collections::VecDeque;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;
use tokio::time::Instant;

use crate::auth::Caller;

/// The audit log, relative to the bridge's home.
pub const AUDIT_FILE: &str = ".config/quewd/session-bridge-sends.jsonl";
/// Most replies in [`SEND_WINDOW`], for all callers together.
pub const SEND_LIMIT_PER_WINDOW: usize = 10;
/// The rate-limit window.
pub const SEND_WINDOW: Duration = Duration::from_secs(60);
/// How many records `GET /hermes/sends` returns.
const RECENT: usize = 200;

/// One send attempt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendRecord {
    /// Milliseconds since the Unix epoch.
    pub at_ms: u64,
    /// The Quewd user the token belongs to.
    pub user_id: String,
    /// The agent the caller says it is, if it said.
    pub agent: Option<String>,
    /// The Hermes conversation key.
    pub conversation: String,
    /// Hermes' exact target, when one was found.
    pub target: Option<String>,
    /// SHA-256 of the text, hex.
    pub text_sha256: String,
    /// `sent`, `unknown` (may have gone out), `refused` or `rate-limited`.
    pub outcome: String,
}

impl SendRecord {
    /// A record stamped now.
    pub fn new(
        caller: &Caller,
        agent: Option<String>,
        conversation: &str,
        target: Option<String>,
        text: &str,
        outcome: &str,
    ) -> Self {
        Self {
            at_ms: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
                .unwrap_or(0),
            user_id: caller.user_id.clone(),
            agent,
            conversation: conversation.to_owned(),
            target,
            text_sha256: format!("{:x}", Sha256::digest(text.as_bytes())),
            outcome: outcome.to_owned(),
        }
    }
}

/// The audit log and the send cap.
pub struct Audit {
    path: PathBuf,
    turns: Mutex<VecDeque<Instant>>,
    write: Mutex<()>,
}

impl Audit {
    /// An audit log at `path`.
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            turns: Mutex::new(VecDeque::new()),
            write: Mutex::new(()),
        }
    }

    /// Takes one send turn; false when the window is full.
    pub async fn take_turn(&self) -> bool {
        let mut turns = self.turns.lock().await;
        while turns.front().is_some_and(|at| at.elapsed() >= SEND_WINDOW) {
            turns.pop_front();
        }
        if turns.len() >= SEND_LIMIT_PER_WINDOW {
            return false;
        }
        turns.push_back(Instant::now());
        true
    }

    /// Appends one record. A log that cannot be written is reported on
    /// stderr; the send result is still returned to the caller.
    pub async fn write(&self, record: SendRecord) {
        let _guard = self.write.lock().await;
        let Ok(mut line) = serde_json::to_vec(&record) else {
            return;
        };
        line.push(b'\n');
        if let Some(dir) = self.path.parent() {
            let _ = tokio::fs::create_dir_all(dir).await;
        }
        let opened = tokio::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)
            .await;
        let written = match opened {
            Ok(mut file) => file.write_all(&line).await,
            Err(error) => Err(error),
        };
        if written.is_err() {
            eprintln!("quewd-session-bridge: could not write the send audit log");
        }
    }

    /// The newest records, newest last.
    pub async fn recent(&self) -> Vec<SendRecord> {
        let _guard = self.write.lock().await;
        let text = tokio::fs::read_to_string(&self.path)
            .await
            .unwrap_or_default();
        let records: Vec<SendRecord> = text
            .lines()
            .filter_map(|line| serde_json::from_str(line).ok())
            .collect();
        let skip = records.len().saturating_sub(RECENT);
        records.into_iter().skip(skip).collect()
    }
}

#[cfg(test)]
mod test;
