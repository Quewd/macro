//! Mirrored sessions and the values that name them.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// Longest computer name or session id accepted.
pub const MAX_ID_LEN: usize = 128;
/// Longest title or project kept; longer ones are cut.
pub const MAX_TITLE_LEN: usize = 512;
/// Longest folder path kept; longer ones are cut.
pub const MAX_CWD_LEN: usize = 1024;
/// Longest "started in" label kept; longer ones are cut.
pub const MAX_STARTED_IN_LEN: usize = 32;
/// Most sessions one computer may mirror at once.
pub const MAX_SESSIONS: usize = 5000;
/// Most computers one person may mirror from.
pub const MAX_COMPUTERS: u32 = 10;
/// A computer that has not sent its list for this many days drops out.
pub const STALE_AFTER_DAYS: u32 = 30;

/// The agent a session belongs to.
#[derive(
    Clone,
    Copy,
    Debug,
    PartialEq,
    Eq,
    Hash,
    Serialize,
    Deserialize,
    utoipa::ToSchema,
    strum::EnumString,
    strum::Display,
    strum::AsRefStr,
)]
#[serde(rename_all = "camelCase")]
#[strum(serialize_all = "camelCase")]
pub enum SessionSource {
    /// Claude Code.
    ClaudeCode,
    /// Codex.
    Codex,
    /// Grok's desktop agent.
    Grok,
    /// A ChatGPT (or Atlas) chat, imported from its data export.
    ChatGpt,
    /// A claude.ai chat, imported from its data export.
    ClaudeAi,
    /// A grok.com chat, imported from its data export.
    GrokChat,
}

/// Why a value naming a computer or session was refused.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
#[error("must be 1 to {MAX_ID_LEN} letters, digits, '.', '-', '_' or spaces")]
pub struct InvalidName;

fn checked(value: String) -> Result<String, InvalidName> {
    let fits = (1..=MAX_ID_LEN).contains(&value.len());
    let plain = value
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' '));
    (fits && plain && value.trim() == value)
        .then_some(value)
        .ok_or(InvalidName)
}

/// The computer a list came from, as the desktop app names it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(try_from = "String", into = "String")]
#[schema(value_type = String)]
pub struct ComputerName(String);

impl TryFrom<String> for ComputerName {
    type Error = InvalidName;
    fn try_from(value: String) -> Result<Self, Self::Error> {
        checked(value).map(Self)
    }
}

impl From<ComputerName> for String {
    fn from(value: ComputerName) -> Self {
        value.0
    }
}

impl ComputerName {
    /// The name as text.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// A session's id at its agent (a uuid for all three today).
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(try_from = "String", into = "String")]
#[schema(value_type = String)]
pub struct SessionId(String);

impl TryFrom<String> for SessionId {
    type Error = InvalidName;
    fn try_from(value: String) -> Result<Self, Self::Error> {
        checked(value).map(Self)
    }
}

impl From<SessionId> for String {
    fn from(value: SessionId) -> Self {
        value.0
    }
}

impl SessionId {
    /// The id as text.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// One session as the list shows it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct MirroredSession {
    /// The agent it runs in.
    pub source: SessionSource,
    /// Its id at that agent.
    pub id: SessionId,
    /// Its title, or the first thing asked.
    pub title: String,
    /// The project folder's name.
    pub project: String,
    /// The folder it runs in.
    pub cwd: String,
    /// Where it was started (terminal, an app, a program).
    pub started_in: String,
    /// When it last changed.
    pub last_activity_at: DateTime<Utc>,
}

/// A mirrored session together with the computer it is on.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ComputerSession {
    /// The computer the session is on.
    pub computer: ComputerName,
    /// The session.
    #[serde(flatten)]
    pub session: MirroredSession,
}

/// Why mirroring failed.
#[derive(Debug, thiserror::Error)]
pub enum MirrorError {
    /// More sessions than one computer may mirror.
    #[error("at most {MAX_SESSIONS} sessions per computer")]
    TooMany,
    /// Another computer would pass the per-person cap.
    #[error("at most {MAX_COMPUTERS} computers")]
    TooManyComputers,
    /// Storage failed.
    #[error("internal error")]
    Internal(rootcause::Report),
}
