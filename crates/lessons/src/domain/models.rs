use chrono::{DateTime, Utc};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Where a lesson came from.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, utoipa::ToSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum LessonSource {
    /// A tool call failed.
    ToolFailure,
    /// The user corrected what the agent did or said.
    UserCorrection,
    /// The user rejected or undid the agent's result, or refused an approval.
    UserRejection,
    /// The agent noted something it worked out itself.
    AgentNote,
}

impl LessonSource {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::ToolFailure => "tool_failure",
            Self::UserCorrection => "user_correction",
            Self::UserRejection => "user_rejection",
            Self::AgentNote => "agent_note",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "tool_failure" => Some(Self::ToolFailure),
            "user_correction" => Some(Self::UserCorrection),
            "user_rejection" => Some(Self::UserRejection),
            "agent_note" => Some(Self::AgentNote),
            _ => None,
        }
    }
}

/// Whether a lesson is still used.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, utoipa::ToSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum LessonStatus {
    /// Loaded into turns when relevant.
    Active,
    /// Contradicted enough times that it is never loaded; kept for Settings.
    Retired,
}

impl LessonStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Retired => "retired",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "active" => Some(Self::Active),
            "retired" => Some(Self::Retired),
            _ => None,
        }
    }
}

/// What happened when an agent applied a lesson.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, JsonSchema, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    /// Following the lesson worked.
    Helped,
    /// Following the lesson did not work, or the user said it is wrong.
    Contradicted,
}

/// One lesson, as stored.
#[derive(Debug, Clone, PartialEq, Serialize, JsonSchema, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Lesson {
    pub id: Uuid,
    /// The kind of task: `tasks`, `tool:CreateDocument`, `code:crm`, `general`.
    pub scope: String,
    /// What was tried.
    pub tried: String,
    /// What went wrong.
    pub went_wrong: String,
    /// What to do instead. Empty until an agent supplies the fix.
    pub do_instead: String,
    pub source: LessonSource,
    /// Who wrote it: `quew`, `claude-code`, `codex`, ...
    pub agent: String,
    pub status: LessonStatus,
    /// Proven enough to load on every turn.
    pub promoted: bool,
    pub confirmations: i32,
    pub contradictions: i32,
    /// How many times the same mistake was recorded.
    pub occurrences: i32,
    pub times_loaded: i32,
    pub fingerprint: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub last_loaded_at: Option<DateTime<Utc>>,
}

/// A lesson an agent or host wants to record.
#[derive(Debug, Clone, PartialEq)]
pub struct NewLesson {
    pub scope: String,
    pub tried: String,
    pub went_wrong: String,
    pub do_instead: Option<String>,
    pub source: LessonSource,
    pub agent: String,
}
