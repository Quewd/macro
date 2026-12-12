//! The old quewd.com connector's tools, under their old names and arguments,
//! so an agent set up against that connector works unchanged against V2.
//!
//! Each tool is a fixed SDK program (`quewd_connector/<name>.ts`) run as the
//! signed-in user through the same code-mode service `ExecuteCode` uses, so
//! the SDK's permission checks, metering and attribution apply unchanged. The
//! call's validated arguments replace the program's [`INPUT_SLOT`]; the
//! program's `data` is the tool's result. `list_stages` needs no program.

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

/// Each connector call's deadline, code mode's longest.
const TIMEOUT_MS: u64 = 30_000;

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

/// The program for `name`, with `input` in its argument slot.
pub(crate) fn program_source(name: &str, input: &impl Serialize) -> Result<String, ToolCallError> {
    let program = PROGRAMS
        .iter()
        .find_map(|(tool, program)| (*tool == name).then_some(*program))
        .ok_or_else(|| failure(format!("No program for {name}.")))?;
    let input = serde_json::to_string(input).map_err(|error| failure(error.to_string()))?;
    Ok(program.replacen(INPUT_SLOT, &format!("({input}) as Input"), 1))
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

/// List the brands (clients) on this account that you can see.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "list_brands",
    description = "List the brands (clients) on this account that you can see."
)]
pub struct ListBrands {
    /// Include archived (hidden) brands.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include_archived: Option<bool>,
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
    description = "List the projects on this account that you can see."
)]
pub struct ListProjects {
    /// Only this brand's projects; V2 does not file projects by brand, so every project is listed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub brand_id: Option<String>,
    /// Include archived projects.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include_archived: Option<bool>,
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

/// A task's Status in V2, as the SDK's `Task.setStatus` takes it.
const STAGES: [(&str, &str); 5] = [
    ("not_started", "Not started"),
    ("in_progress", "In progress"),
    ("in_review", "In review"),
    ("completed", "Completed"),
    ("canceled", "Canceled"),
];

#[async_trait]
impl AsyncTool<UserCodeModeToolContext> for ListStages {
    type Output = Value;

    async fn call(
        &self,
        _context: ServiceContext<UserCodeModeToolContext>,
        _request: RequestContext,
    ) -> ToolResult<Self::Output> {
        let stages: Vec<Value> = STAGES
            .iter()
            .enumerate()
            .map(|(position, (id, name))| {
                serde_json::json!({"id": id, "name": name, "position": position})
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
    description = "List tasks you can see, optionally filtered by stage or a search term."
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
    pub stage_id: Option<String>,
    /// Only tasks whose title contains this text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search: Option<String>,
    /// Include completed and canceled tasks.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include_archived: Option<bool>,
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
    description = "List your chat inbox: channels and direct messages with their last message."
)]
pub struct ListConversations {
    /// Only conversations matching this text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub query: Option<String>,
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
    description = "List the call recordings you can see."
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
    pub cursor: Option<String>,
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
program_tool!(
    GetRecordingTranscript,
    "get_recording_transcript",
    ToolAnnotations::read_only("Get a recording transcript")
);

/// Create a task in a project.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(title = "create_task", description = "Create a task in a project.")]
pub struct CreateTask {
    /// The project (folder) it is filed in.
    pub project_id: String,
    /// The task's title.
    pub title: String,
    /// The task's description, in Markdown.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Its stage (list_stages); not_started by default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_id: Option<String>,
    /// When it is due: an ISO 8601 date and time with an offset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deadline: Option<chrono::DateTime<chrono::FixedOffset>>,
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
    description = "Add a comment to a task. V2 comments are seen by everyone the task is shared with."
)]
pub struct AddTaskComment {
    /// The task.
    pub task_id: String,
    /// The comment.
    pub body: String,
    /// INTERNAL (default) or CLIENT; V2 has one audience per task.
    #[serde(default)]
    pub visibility: CommentVisibility,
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
    /// The message.
    pub body: String,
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
    description = "Move a task to any stage (see list_stages), as you. A note is added as a comment."
)]
pub struct UpdateTaskStatus {
    /// The task.
    pub task_id: String,
    /// The stage (list_stages).
    pub stage_id: String,
    /// Added to the task as a comment.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}
program_tool!(
    UpdateTaskStatus,
    "update_task_status",
    ToolAnnotations::destructive("Move a task").with_idempotent()
);

/// Create a booking link.
///
/// V2 creates a bookable event only on the user's quoted approval
/// (`userConfirmation`), and the old tool's arguments carry none, so this
/// tool never writes: it answers as the old connector did when its policy
/// held a write for the person.
#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "create_booking_link",
    description = "Ask to create a booking link. Quewd V2 creates bookable events only on the person's own approval, so this returns confirmation_required and changes nothing: the person creates the link in Quewd Calendar, or approves it through ExecuteCode (macro.calendar.booking.createLink with their quoted approval)."
)]
pub struct CreateBookingLink {
    /// The event's title.
    pub title: String,
    /// The link's path segment.
    pub slug: String,
    /// The meeting length, 5 to 720 minutes.
    #[schemars(range(min = 5, max = 720))]
    pub duration_minutes: u16,
    /// What the meeting is for.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}
impl ToolAnnotated for CreateBookingLink {
    const ANNOTATIONS: ToolAnnotations = ToolAnnotations::additive("Create a booking link");
}

#[async_trait]
impl AsyncTool<UserCodeModeToolContext> for CreateBookingLink {
    type Output = Value;

    async fn call(
        &self,
        _context: ServiceContext<UserCodeModeToolContext>,
        _request: RequestContext,
    ) -> ToolResult<Self::Output> {
        Ok(serde_json::json!({
            "status": "confirmation_required",
            "title": self.title,
            "slug": self.slug,
            "durationMinutes": self.duration_minutes,
            "message": "Nothing was created. Quewd V2 creates booking links only on the person's own approval: they create it in Quewd Calendar, or quote their approval for ExecuteCode to pass as userConfirmation.",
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
    /// Recipients' email addresses.
    pub to: Vec<String>,
    /// Copied addresses.
    #[serde(default)]
    pub cc: Vec<String>,
    /// The subject.
    pub subject: String,
    /// The plain-text body.
    pub body: String,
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
    description = "Summarize your Quew, your open tasks: how many are open and late, and the first 20 with due dates and links. Read only."
)]
pub struct GetQuew {}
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
    description = "List your Quew items (open queue or history), optionally filtered (TO_DO, LATE, REVISION, INCOMPLETE, DELIVERED) or searched: kind, state, due date and links. Read only."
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
    description = "Change a task's title, description, due date (deadline) or stage. Change at least one."
)]
pub struct UpdateTask {
    /// The task.
    pub task_id: String,
    /// The new title.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// The new description, in Markdown; null clears it.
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
    pub stage_id: Option<String>,
}

impl ToolAnnotated for UpdateTask {
    const ANNOTATIONS: ToolAnnotations =
        ToolAnnotations::destructive("Update a task").with_idempotent();
}

#[async_trait]
impl AsyncTool<UserCodeModeToolContext> for UpdateTask {
    type Output = Value;

    async fn call(
        &self,
        context: ServiceContext<UserCodeModeToolContext>,
        request: RequestContext,
    ) -> ToolResult<Self::Output> {
        if self.title.is_none()
            && self.description.is_none()
            && self.deadline.is_none()
            && self.stage_id.is_none()
        {
            return Err(failure(
                "Change at least one of title, description, deadline or stageId.".to_owned(),
            ));
        }
        run("update_task", self, &context, request).await
    }
}
