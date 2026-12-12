//! The old quewd.com connector's tools, under their old names and arguments,
//! so an agent set up against that connector works unchanged against V2.
//!
//! Each tool is a fixed SDK program (`quewd_connector/<name>.ts`) run as the
//! signed-in user through the same code-mode service `ExecuteCode` uses, so
//! the SDK's permission checks, metering and attribution apply unchanged. The
//! call's arguments are checked against the old connector's bounds, then
//! replace the program's [`INPUT_SLOT`]; every program runs after the shared
//! [`PRELUDE`], and its `data` is the tool's result. `list_stages` and
//! `create_booking_link` run no program.

use super::{UserCodeModeToolContext, tool_error, user_toolset};
use crate::domain::{ExecutionStatus, Program, ProgramRequest};
use ai_toolset::{
    AsyncTool, AsyncToolCollection, RequestContext, ServiceContext, ToolAnnotated, ToolAnnotations,
    ToolCallError, ToolResult,
};
use async_trait::async_trait;
use schemars::JsonSchema;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

#[cfg(test)]
mod test;

/// Where a program's arguments go: every program declares
/// `const input = {} as Input;` exactly once.
pub(crate) const INPUT_SLOT: &str = "{} as Input";

/// Constants and helpers every program shares (property ids, bounded
/// concurrency), prepended to each program.
pub(crate) const PRELUDE: &str = include_str!("quewd_connector/shared.ts");

/// Each connector call's deadline, code mode's longest.
const TIMEOUT_MS: u64 = 30_000;

/// The old connector's id bound.
const ID_MAX: usize = 128;
/// The old connector's search, query and cursor bound.
const SEARCH_MAX: usize = 200;
/// The old connector's task title bound.
const TITLE_MAX: usize = 300;
/// The old connector's task description bound.
const DESCRIPTION_MAX: usize = 20_000;
/// The old connector's comment, chat message and note bound.
const MESSAGE_MAX: usize = 10_000;
/// The old connector's recipient list bound.
const RECIPIENTS_MAX: usize = 50;
/// The old connector's email subject bound.
const SUBJECT_MAX: usize = 500;
/// The old connector's email body bound.
const EMAIL_BODY_MAX: usize = 50_000;
/// The old connector's booking title bound.
const BOOKING_TITLE_MAX: usize = 120;
/// The old connector's booking description bound.
const BOOKING_DESCRIPTION_MAX: usize = 2_000;

/// Code mode for the public MCP: `ExecuteCode` and its discovery tools, and
/// the old connector's named tools beside them.
pub fn public_toolset() -> AsyncToolCollection<UserCodeModeToolContext> {
    user_toolset()
        .add_tool::<ListBrands, UserCodeModeToolContext>()
        .add_tool::<ListProjects, UserCodeModeToolContext>()
        .add_tool::<ListStages, UserCodeModeToolContext>()
        .add_tool::<ListTasks, UserCodeModeToolContext>()
        .add_tool::<GetTask, UserCodeModeToolContext>()
        .add_tool::<ListTaskComments, UserCodeModeToolContext>()
        .add_tool::<ListTaskRevisionNotes, UserCodeModeToolContext>()
        .add_tool::<ListConversations, UserCodeModeToolContext>()
        .add_tool::<ListMessages, UserCodeModeToolContext>()
        .add_tool::<ListBookings, UserCodeModeToolContext>()
        .add_tool::<ListRecordings, UserCodeModeToolContext>()
        .add_tool::<GetRecordingTranscript, UserCodeModeToolContext>()
        .add_tool::<CreateTask, UserCodeModeToolContext>()
        .add_tool::<AddTaskComment, UserCodeModeToolContext>()
        .add_tool::<SendChatMessage, UserCodeModeToolContext>()
        .add_tool::<UpdateTaskStatus, UserCodeModeToolContext>()
        .add_tool::<CreateBookingLink, UserCodeModeToolContext>()
        .add_tool::<DraftEmail, UserCodeModeToolContext>()
        .add_tool::<GetQuew, UserCodeModeToolContext>()
        .add_tool::<ListQuewItems, UserCodeModeToolContext>()
        .add_tool::<UpdateTask, UserCodeModeToolContext>()
}

/// The connector tools' names, in the old catalogue's order.
pub const CONNECTOR_TOOLS: [&str; 21] = [
    "list_brands",
    "list_projects",
    "list_stages",
    "list_tasks",
    "get_task",
    "list_task_comments",
    "list_task_revision_notes",
    "list_conversations",
    "list_messages",
    "list_bookings",
    "list_recordings",
    "get_recording_transcript",
    "create_task",
    "add_task_comment",
    "send_chat_message",
    "update_task_status",
    "create_booking_link",
    "draft_email",
    "get_quew",
    "list_quew_items",
    "update_task",
];

/// Every program, by tool name, for checks that run them all.
pub(crate) const PROGRAMS: [(&str, &str); 19] = [
    (
        "list_brands",
        include_str!("quewd_connector/list_brands.ts"),
    ),
    (
        "list_projects",
        include_str!("quewd_connector/list_projects.ts"),
    ),
    ("list_tasks", include_str!("quewd_connector/list_tasks.ts")),
    ("get_task", include_str!("quewd_connector/get_task.ts")),
    (
        "list_task_comments",
        include_str!("quewd_connector/list_task_comments.ts"),
    ),
    (
        "list_task_revision_notes",
        include_str!("quewd_connector/list_task_revision_notes.ts"),
    ),
    (
        "list_conversations",
        include_str!("quewd_connector/list_conversations.ts"),
    ),
    (
        "list_messages",
        include_str!("quewd_connector/list_messages.ts"),
    ),
    (
        "list_bookings",
        include_str!("quewd_connector/list_bookings.ts"),
    ),
    (
        "list_recordings",
        include_str!("quewd_connector/list_recordings.ts"),
    ),
    (
        "get_recording_transcript",
        include_str!("quewd_connector/get_recording_transcript.ts"),
    ),
    (
        "create_task",
        include_str!("quewd_connector/create_task.ts"),
    ),
    (
        "add_task_comment",
        include_str!("quewd_connector/add_task_comment.ts"),
    ),
    (
        "send_chat_message",
        include_str!("quewd_connector/send_chat_message.ts"),
    ),
    (
        "update_task_status",
        include_str!("quewd_connector/update_task_status.ts"),
    ),
    (
        "draft_email",
        include_str!("quewd_connector/draft_email.ts"),
    ),
    ("get_quew", include_str!("quewd_connector/get_quew.ts")),
    (
        "list_quew_items",
        include_str!("quewd_connector/list_quew_items.ts"),
    ),
    (
        "update_task",
        include_str!("quewd_connector/update_task.ts"),
    ),
];

/// The program for `name`: the prelude, then the program with `input` in its
/// argument slot. Refused when it would pass code mode's source limit.
pub(crate) fn program_source(name: &str, input: &impl Serialize) -> Result<String, ToolCallError> {
    let program = PROGRAMS
        .iter()
        .find_map(|(tool, program)| (*tool == name).then_some(*program))
        .ok_or_else(|| failure(format!("No program for {name}.")))?;
    let input = serde_json::to_string(input).map_err(|error| failure(error.to_string()))?;
    let source = format!(
        "{PRELUDE}\n{}",
        program.replacen(INPUT_SLOT, &format!("({input}) as Input"), 1)
    );
    let limit = code_execution::domain::Limits::default().max_source_bytes;
    if source.len() > limit {
        return Err(failure(format!(
            "The arguments are too large for one call ({} bytes with the program; the limit is {limit}). Shorten the longest text.",
            source.len()
        )));
    }
    Ok(source)
}

fn failure(description: String) -> ToolCallError {
    ToolCallError {
        internal_error: anyhow::Error::msg(description.clone()),
        description,
    }
}

/// Run `name`'s program as the caller and give back its `data`.
async fn run(
    name: &str,
    input: &impl Serialize,
    context: &ServiceContext<UserCodeModeToolContext>,
    request: RequestContext,
) -> ToolResult<Value> {
    let receipt = context
        .service
        .execute(
            &request.user_id,
            &context.caller,
            context.session,
            ProgramRequest {
                program: Program::Source(program_source(name, input)?),
                timeout_ms: TIMEOUT_MS,
            },
            request.cancel,
        )
        .await
        .map_err(tool_error)?;
    match receipt.status {
        ExecutionStatus::Succeeded => Ok(match receipt.result {
            Some(Value::Object(mut fields)) if fields.contains_key("data") => {
                fields.remove("data").unwrap_or(Value::Null)
            }
            other => other.unwrap_or(Value::Null),
        }),
        status => Err(failure(receipt.error.unwrap_or_else(|| {
            format!("{name} did not finish ({status:?}); nothing more is known.")
        }))),
    }
}

/// Present (even as `null`) versus absent, for arguments where `null` clears.
fn present<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

/// The old connector's argument bounds, checked before any program runs.
pub(crate) trait Bounded {
    /// Why the arguments are refused, if they are.
    fn check(&self) -> Result<(), String>;
}

/// `value` has `min..=max` characters, counted after trimming when `trim`.
fn length(field: &str, value: &str, min: usize, max: usize, trim: bool) -> Result<(), String> {
    let counted = if trim { value.trim() } else { value }.chars().count();
    if counted < min {
        return Err(format!("{field} must not be empty."));
    }
    if counted > max {
        return Err(format!(
            "{field} is {counted} characters; the most is {max}."
        ));
    }
    Ok(())
}

fn id(field: &str, value: &str) -> Result<(), String> {
    length(field, value, 1, ID_MAX, false)
}

fn maybe(field: &str, value: Option<&str>, max: usize) -> Result<(), String> {
    value.map_or(Ok(()), |value| length(field, value, 0, max, false))
}

fn maybe_id(field: &str, value: Option<&str>) -> Result<(), String> {
    value.map_or(Ok(()), |value| id(field, value))
}

fn within(field: &str, value: u16, min: u16, max: u16) -> Result<(), String> {
    if (min..=max).contains(&value) {
        Ok(())
    } else {
        Err(format!("{field} must be from {min} to {max}."))
    }
}

/// An email address as the old connector took one: a local part, one `@`,
/// a dotted domain, no spaces.
fn email(field: &str, value: &str) -> Result<(), String> {
    let valid = value.split_once('@').is_some_and(|(local, domain)| {
        !local.is_empty()
            && domain.contains('.')
            && !domain.starts_with('.')
            && !domain.ends_with('.')
            && !domain.contains('@')
    }) && !value.chars().any(char::is_whitespace);
    if valid {
        Ok(())
    } else {
        Err(format!(
            "{field} has an address that is not an email: {value}"
        ))
    }
}

/// A tool whose whole work is its program.
macro_rules! program_tool {
    ($tool:ident, $name:literal, $annotations:expr) => {
        impl ToolAnnotated for $tool {
            const ANNOTATIONS: ToolAnnotations = $annotations;
        }

        #[async_trait]
        impl AsyncTool<UserCodeModeToolContext> for $tool {
            type Output = Value;

            async fn call(
                &self,
                context: ServiceContext<UserCodeModeToolContext>,
                request: RequestContext,
            ) -> ToolResult<Self::Output> {
                self.check().map_err(failure)?;
                run($name, self, &context, request).await
            }
        }
    };
}

const fn page_of_30() -> u8 {
    30
}

const fn page_of_20() -> u8 {
    20
}

/// A task's stage: its Status in V2, as the SDK's `Task.setStatus` takes it.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    /// Not started.
    NotStarted,
    /// In progress.
    InProgress,
    /// In review.
    InReview,
    /// Completed.
    Completed,
    /// Canceled.
    Canceled,
}

impl Stage {
    /// Every stage, in board order.
    pub const ALL: [Stage; 5] = [
        Stage::NotStarted,
        Stage::InProgress,
        Stage::InReview,
        Stage::Completed,
        Stage::Canceled,
    ];

    /// The stage's display name.
    pub const fn name(self) -> &'static str {
        match self {
            Stage::NotStarted => "Not started",
            Stage::InProgress => "In progress",
            Stage::InReview => "In review",
            Stage::Completed => "Completed",
            Stage::Canceled => "Canceled",
        }
    }
}

/// List the brands (clients) on this account that you can see.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "list_brands",
    description = "List the brands (clients) on this account that you can see, up to 100; truncated says when there are more."
)]
pub struct ListBrands {
    /// Include archived (hidden) brands.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include_archived: Option<bool>,
}
impl Bounded for ListBrands {
    fn check(&self) -> Result<(), String> {
        Ok(())
    }
}
program_tool!(
    ListBrands,
    "list_brands",
    ToolAnnotations::read_only("List brands")
);

/// List the projects on this account that you can see.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "list_projects",
    description = "List the projects on this account that you can see, up to 200; truncated says when there are more."
)]
pub struct ListProjects {
    /// Only this brand's projects; V2 does not file projects by brand, so every project is listed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub brand_id: Option<String>,
    /// Include archived projects.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include_archived: Option<bool>,
}
impl Bounded for ListProjects {
    fn check(&self) -> Result<(), String> {
        maybe_id("brandId", self.brand_id.as_deref())
    }
}
program_tool!(
    ListProjects,
    "list_projects",
    ToolAnnotations::read_only("List projects")
);

/// List the task stages.
#[derive(Deserialize, Serialize, JsonSchema)]
#[schemars(
    title = "list_stages",
    description = "List the task stages (columns). Use a stage id with update_task_status, update_task or create_task."
)]
pub struct ListStages {}

impl ToolAnnotated for ListStages {
    const ANNOTATIONS: ToolAnnotations = ToolAnnotations::read_only("List stages");
}

#[async_trait]
impl AsyncTool<UserCodeModeToolContext> for ListStages {
    type Output = Value;

    async fn call(
        &self,
        _context: ServiceContext<UserCodeModeToolContext>,
        _request: RequestContext,
    ) -> ToolResult<Self::Output> {
        let stages: Vec<Value> = Stage::ALL
            .iter()
            .enumerate()
            .map(|(position, stage)| {
                serde_json::json!({"id": stage, "name": stage.name(), "position": position})
            })
            .collect();
        Ok(serde_json::json!({ "stages": stages }))
    }
}

/// List tasks you can see.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "list_tasks",
    description = "List tasks you can see, optionally filtered by stage or a search term. Reads your 500 most recent tasks; truncated says when there are more."
)]
pub struct ListTasks {
    /// Only this project's tasks; V2 does not filter tasks by project, so use search.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    /// Only this brand's tasks; V2 does not filter tasks by brand, so use search.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub brand_id: Option<String>,
    /// Only tasks at this stage (list_stages).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_id: Option<Stage>,
    /// Only tasks whose title contains this text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search: Option<String>,
    /// Include completed and canceled tasks.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include_archived: Option<bool>,
}
impl Bounded for ListTasks {
    fn check(&self) -> Result<(), String> {
        maybe_id("projectId", self.project_id.as_deref())?;
        maybe_id("brandId", self.brand_id.as_deref())?;
        maybe("search", self.search.as_deref(), SEARCH_MAX)
    }
}
program_tool!(
    ListTasks,
    "list_tasks",
    ToolAnnotations::read_only("List tasks")
);

/// Read one task in full.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "get_task",
    description = "Read one task in full: title, stage, deadline, assignees and description."
)]
pub struct GetTask {
    /// The task.
    pub task_id: String,
}
impl Bounded for GetTask {
    fn check(&self) -> Result<(), String> {
        id("taskId", &self.task_id)
    }
}
program_tool!(
    GetTask,
    "get_task",
    ToolAnnotations::read_only("Get a task")
);

/// Which comment threads to read.
#[derive(Clone, Copy, Default, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum CommentFilter {
    /// Every thread.
    #[default]
    All,
    /// Unresolved threads.
    Open,
    /// Resolved threads.
    Resolved,
}

/// Read the comments on one task.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "list_task_comments",
    description = "Read the comments on one task: text, author, when, and whether its thread is resolved."
)]
pub struct ListTaskComments {
    /// The task.
    pub task_id: String,
    /// all (default), open or resolved threads.
    #[serde(default)]
    pub filter: CommentFilter,
}
impl Bounded for ListTaskComments {
    fn check(&self) -> Result<(), String> {
        id("taskId", &self.task_id)
    }
}
program_tool!(
    ListTaskComments,
    "list_task_comments",
    ToolAnnotations::read_only("List task comments")
);

/// Read the decisions recorded on one task.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "list_task_revision_notes",
    description = "Read the approve and send-back decisions recorded on one task. Quewd V2 records none separately: review notes are task comments (list_task_comments)."
)]
pub struct ListTaskRevisionNotes {
    /// The task.
    pub task_id: String,
}
impl Bounded for ListTaskRevisionNotes {
    fn check(&self) -> Result<(), String> {
        id("taskId", &self.task_id)
    }
}
program_tool!(
    ListTaskRevisionNotes,
    "list_task_revision_notes",
    ToolAnnotations::read_only("List task revision notes")
);

/// List your chat inbox.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "list_conversations",
    description = "List your chat inbox, up to 50 channels and direct messages with their last message; truncated says when there are more."
)]
pub struct ListConversations {
    /// Only conversations matching this text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub query: Option<String>,
}
impl Bounded for ListConversations {
    fn check(&self) -> Result<(), String> {
        maybe("query", self.query.as_deref(), SEARCH_MAX)
    }
}
program_tool!(
    ListConversations,
    "list_conversations",
    ToolAnnotations::read_only("List conversations")
);

/// Read the messages in one conversation.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "list_messages",
    description = "Read the messages in one chat conversation, newest first."
)]
pub struct ListMessages {
    /// The conversation.
    pub channel_id: String,
    /// Accepted for compatibility; V2 returns the newest `limit` messages.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// How many messages, 1 to 100 (default 30).
    #[serde(default = "page_of_30")]
    #[schemars(range(min = 1, max = 100))]
    pub limit: u8,
}
impl Bounded for ListMessages {
    fn check(&self) -> Result<(), String> {
        id("channelId", &self.channel_id)?;
        maybe("cursor", self.cursor.as_deref(), SEARCH_MAX)?;
        within("limit", self.limit.into(), 1, 100)
    }
}
program_tool!(
    ListMessages,
    "list_messages",
    ToolAnnotations::read_only("List messages")
);

/// Which bookings to list.
#[derive(Clone, Copy, Default, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum BookingScope {
    /// From now on.
    #[default]
    Upcoming,
    /// Before now.
    Past,
    /// Cancelled ones.
    Cancelled,
}

/// List your calendar bookings.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "list_bookings",
    description = "List your calendar bookings: upcoming, past or cancelled (within a year)."
)]
pub struct ListBookings {
    /// upcoming (default), past or cancelled.
    #[serde(default)]
    pub scope: BookingScope,
}
impl Bounded for ListBookings {
    fn check(&self) -> Result<(), String> {
        Ok(())
    }
}
program_tool!(
    ListBookings,
    "list_bookings",
    ToolAnnotations::read_only("List bookings")
);

/// The old recording kinds.
#[derive(Clone, Copy, Deserialize, Serialize, JsonSchema)]
pub enum RecordingKind {
    /// A screen recording.
    #[serde(rename = "QAPTURE")]
    Qapture,
    /// A call recording.
    #[serde(rename = "QONNECT")]
    Qonnect,
}

/// List the recordings you can see.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "list_recordings",
    description = "List the call recordings you can see, newest 50; truncated says when there are more."
)]
pub struct ListRecordings {
    /// Accepted for compatibility; V2 recordings are calls.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<RecordingKind>,
    /// Only recordings matching this text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search: Option<String>,
    /// Accepted for compatibility; V2 returns the newest 50.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<uuid::Uuid>,
}
impl Bounded for ListRecordings {
    fn check(&self) -> Result<(), String> {
        maybe("search", self.search.as_deref(), SEARCH_MAX)
    }
}
program_tool!(
    ListRecordings,
    "list_recordings",
    ToolAnnotations::read_only("List recordings")
);

/// Read one recording's transcript.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "get_recording_transcript",
    description = "Read the transcript (segments with timings) of one recording."
)]
pub struct GetRecordingTranscript {
    /// The recording.
    pub recording_id: uuid::Uuid,
}
impl Bounded for GetRecordingTranscript {
    fn check(&self) -> Result<(), String> {
        Ok(())
    }
}
program_tool!(
    GetRecordingTranscript,
    "get_recording_transcript",
    ToolAnnotations::read_only("Get a recording transcript")
);

/// Create a task in a project.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "create_task",
    description = "Create a task in a project. If it is created but a later step fails, the result still has its id and a warning: do not create it again."
)]
pub struct CreateTask {
    /// The project (folder) it is filed in.
    pub project_id: String,
    /// The task's title, 1 to 300 characters.
    pub title: String,
    /// The task's description, in Markdown, up to 20,000 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Its stage (list_stages); not_started by default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_id: Option<Stage>,
    /// When it is due: an ISO 8601 date and time with an offset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deadline: Option<chrono::DateTime<chrono::FixedOffset>>,
}
impl Bounded for CreateTask {
    fn check(&self) -> Result<(), String> {
        id("projectId", &self.project_id)?;
        length("title", &self.title, 1, TITLE_MAX, true)?;
        maybe("description", self.description.as_deref(), DESCRIPTION_MAX)
    }
}
program_tool!(
    CreateTask,
    "create_task",
    ToolAnnotations::additive("Create a task")
);

/// Who an old comment was for.
#[derive(Clone, Copy, Default, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "UPPERCASE")]
pub enum CommentVisibility {
    /// The team only.
    #[default]
    Internal,
    /// The client too.
    Client,
}

/// Comment on a task.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "add_task_comment",
    description = "Add a comment to a task. V2 comments are seen by everyone who can open the task, so an INTERNAL comment is posted only when the task is open to your team alone (no public link, no channel share, no one outside your team); otherwise nothing is posted and the call fails."
)]
pub struct AddTaskComment {
    /// The task.
    pub task_id: String,
    /// The comment, 1 to 10,000 characters.
    pub body: String,
    /// INTERNAL (default): only when no one outside your team can open the task. CLIENT: everyone who can open it.
    #[serde(default)]
    pub visibility: CommentVisibility,
}
impl Bounded for AddTaskComment {
    fn check(&self) -> Result<(), String> {
        id("taskId", &self.task_id)?;
        length("body", &self.body, 1, MESSAGE_MAX, true)
    }
}
program_tool!(
    AddTaskComment,
    "add_task_comment",
    ToolAnnotations::additive("Comment on a task")
);

/// Send a chat message.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "send_chat_message",
    description = "Send a message to a chat conversation as you."
)]
pub struct SendChatMessage {
    /// The conversation.
    pub channel_id: String,
    /// The message, 1 to 10,000 characters.
    pub body: String,
}
impl Bounded for SendChatMessage {
    fn check(&self) -> Result<(), String> {
        id("channelId", &self.channel_id)?;
        length("body", &self.body, 1, MESSAGE_MAX, true)
    }
}
program_tool!(
    SendChatMessage,
    "send_chat_message",
    ToolAnnotations::additive("Send a chat message")
);

/// Move a task to a stage.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "update_task_status",
    description = "Move a task to any stage (see list_stages), as you. A note is added as a comment that everyone who can open the task sees, like the old delivery or revision note; with visibility INTERNAL it is refused, and nothing moves, unless only your team can open the task. If the move succeeds but the note fails, the result says so."
)]
pub struct UpdateTaskStatus {
    /// The task.
    pub task_id: String,
    /// The stage (list_stages).
    pub stage_id: Stage,
    /// Added to the task as a comment, up to 10,000 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// Who the note is for. INTERNAL: posted only when no one outside your
    /// team can open the task, otherwise nothing changes and the call fails.
    /// Left out or CLIENT: everyone who can open the task sees it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visibility: Option<CommentVisibility>,
}
impl Bounded for UpdateTaskStatus {
    fn check(&self) -> Result<(), String> {
        id("taskId", &self.task_id)?;
        maybe("note", self.note.as_deref(), MESSAGE_MAX)
    }
}
program_tool!(
    UpdateTaskStatus,
    "update_task_status",
    ToolAnnotations::destructive("Move a task").with_idempotent()
);

/// Create a booking link.
///
/// V2 creates a bookable event only on the person's quoted approval
/// (`userConfirmation`), and the old tool's arguments carry none, so this
/// tool never writes: it asks the person to confirm, as the old connector
/// did when its policy held a write for the person.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "create_booking_link",
    description = "Ask the person to confirm a new booking link. Quewd V2 creates bookable events only on the person's own approval, so this returns confirmation_required and changes nothing: show the person the message, and once they approve in their own words, create it with ExecuteCode (macro.calendar.booking.createLink, passing their words as userConfirmation) or let them create it in Quewd Calendar."
)]
pub struct CreateBookingLink {
    /// The event's title, 1 to 120 characters.
    pub title: String,
    /// The link's path segment.
    pub slug: String,
    /// The meeting length, 5 to 720 minutes.
    #[schemars(range(min = 5, max = 720))]
    pub duration_minutes: u16,
    /// What the meeting is for, up to 2,000 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}
impl Bounded for CreateBookingLink {
    fn check(&self) -> Result<(), String> {
        length("title", &self.title, 1, BOOKING_TITLE_MAX, true)?;
        id("slug", &self.slug)?;
        within("durationMinutes", self.duration_minutes, 5, 720)?;
        maybe(
            "description",
            self.description.as_deref(),
            BOOKING_DESCRIPTION_MAX,
        )
    }
}

impl ToolAnnotated for CreateBookingLink {
    const ANNOTATIONS: ToolAnnotations = ToolAnnotations::read_only("Create a booking link");
}

#[async_trait]
impl AsyncTool<UserCodeModeToolContext> for CreateBookingLink {
    type Output = Value;

    async fn call(
        &self,
        _context: ServiceContext<UserCodeModeToolContext>,
        _request: RequestContext,
    ) -> ToolResult<Self::Output> {
        self.check().map_err(failure)?;
        Ok(serde_json::json!({
            "status": "confirmation_required",
            "created": false,
            "title": self.title,
            "slug": self.slug,
            "durationMinutes": self.duration_minutes,
            "message": format!(
                "Nothing was created yet. Ask the person: create the booking link \"{}\" ({} minutes) at /{}? Once they say yes in their own words, create it with ExecuteCode, passing their words as userConfirmation, or they can create it in Quewd Calendar.",
                self.title, self.duration_minutes, self.slug
            ),
        }))
    }
}

/// Draft an email.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "draft_email",
    description = "Prepare an email draft for you to review and send yourself in Quewd Mail. Never sends."
)]
pub struct DraftEmail {
    /// Recipients' email addresses, 1 to 50.
    pub to: Vec<String>,
    /// Copied addresses, up to 50.
    #[serde(default)]
    pub cc: Vec<String>,
    /// The subject, up to 500 characters.
    pub subject: String,
    /// The plain-text body, up to 50,000 characters.
    pub body: String,
}
impl Bounded for DraftEmail {
    fn check(&self) -> Result<(), String> {
        if self.to.is_empty() || self.to.len() > RECIPIENTS_MAX {
            return Err(format!("to must have 1 to {RECIPIENTS_MAX} addresses."));
        }
        if self.cc.len() > RECIPIENTS_MAX {
            return Err(format!("cc may have at most {RECIPIENTS_MAX} addresses."));
        }
        self.to
            .iter()
            .try_for_each(|address| email("to", address))?;
        self.cc
            .iter()
            .try_for_each(|address| email("cc", address))?;
        length("subject", &self.subject, 0, SUBJECT_MAX, false)?;
        length("body", &self.body, 0, EMAIL_BODY_MAX, false)
    }
}
program_tool!(
    DraftEmail,
    "draft_email",
    ToolAnnotations::additive("Draft an email")
);

/// Summarize your Quew.
#[derive(Deserialize, Serialize, JsonSchema)]
#[schemars(
    title = "get_quew",
    description = "Summarize your Quew, your open tasks: how many are open and late, and the first 20 with due dates and links. Reads your 500 most recent tasks; truncated says when there are more. Read only."
)]
pub struct GetQuew {}
impl Bounded for GetQuew {
    fn check(&self) -> Result<(), String> {
        Ok(())
    }
}
program_tool!(
    GetQuew,
    "get_quew",
    ToolAnnotations::read_only("Check my Quew")
);

/// The open queue or history.
#[derive(Clone, Copy, Default, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum QuewView {
    /// Open items.
    #[default]
    Queue,
    /// Done items.
    History,
}

/// The old Quew filters.
#[derive(Clone, Copy, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum QuewFilter {
    /// Not started.
    ToDo,
    /// Past due.
    Late,
    /// In review.
    Revision,
    /// In progress.
    Incomplete,
    /// Completed.
    Delivered,
}

/// List your Quew items.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "list_quew_items",
    description = "List your Quew items (open queue or history), optionally filtered (queue only: TO_DO, LATE, REVISION, INCOMPLETE, DELIVERED) or searched: kind, state, due date and links. Reads your 500 most recent tasks; truncated says when there are more. Read only."
)]
pub struct ListQuewItems {
    /// queue (default) or history.
    #[serde(default)]
    pub view: QuewView,
    /// Queue only: TO_DO, LATE, REVISION, INCOMPLETE or DELIVERED.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub filter: Option<QuewFilter>,
    /// Only items whose title contains this text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search: Option<String>,
    /// The nextCursor of the page before.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// How many items, 1 to 50 (default 20).
    #[serde(default = "page_of_20")]
    #[schemars(range(min = 1, max = 50))]
    pub limit: u8,
}
impl Bounded for ListQuewItems {
    fn check(&self) -> Result<(), String> {
        maybe("search", self.search.as_deref(), SEARCH_MAX)?;
        maybe("cursor", self.cursor.as_deref(), SEARCH_MAX)?;
        within("limit", self.limit.into(), 1, 50)
    }
}
program_tool!(
    ListQuewItems,
    "list_quew_items",
    ToolAnnotations::read_only("List my Quew")
);

/// Change a task.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "update_task",
    description = "Change a task's title, description, due date (deadline) or stage. Change at least one. When some changes land and one fails, the result lists both: retry only the failed ones."
)]
pub struct UpdateTask {
    /// The task.
    pub task_id: String,
    /// The new title, 1 to 300 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// The new description, in Markdown, up to 20,000 characters; null clears it.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub description: Option<Option<String>>,
    /// The new due date, an ISO 8601 date and time with an offset; null clears it.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub deadline: Option<Option<chrono::DateTime<chrono::FixedOffset>>>,
    /// Move it to this stage (list_stages).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_id: Option<Stage>,
}
impl Bounded for UpdateTask {
    fn check(&self) -> Result<(), String> {
        id("taskId", &self.task_id)?;
        if self.title.is_none()
            && self.description.is_none()
            && self.deadline.is_none()
            && self.stage_id.is_none()
        {
            return Err(
                "Change at least one of title, description, deadline or stageId.".to_owned(),
            );
        }
        if let Some(title) = &self.title {
            length("title", title, 1, TITLE_MAX, true)?;
        }
        maybe(
            "description",
            self.description.as_ref().and_then(Option::as_deref),
            DESCRIPTION_MAX,
        )
    }
}
program_tool!(
    UpdateTask,
    "update_task",
    ToolAnnotations::destructive("Update a task").with_idempotent()
);
