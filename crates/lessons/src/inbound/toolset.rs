//! The tools every agent shares to read and write lessons.

use crate::domain::{
    Lesson, LessonSource, LessonsError, LessonsRepo, LessonsService, NewLesson, Outcome,
};
use ai_toolset::{
    AsyncTool, AsyncToolCollection, RequestContext, ServiceContext, ToolAnnotated, ToolAnnotations,
    ToolCallError, ToolResult,
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub struct LessonsToolContext<R> {
    pub service: LessonsService<R>,
}

impl<R> Clone for LessonsToolContext<R> {
    fn clone(&self) -> Self {
        Self {
            service: self.service.clone(),
        }
    }
}

/// What an MCP client is told about lessons, wherever its tools are listed.
pub const MCP_INSTRUCTIONS: &str = "Lessons: Quewd keeps what every agent learned from past mistakes on this account. At the start of each task call GetLessons with a sentence saying what you are about to do, and follow what it returns. When a Quewd tool call fails and you recover, or the user corrects or undoes something you did, call RecordLesson with what you tried, what went wrong and what to do instead. After applying a lesson, call RateLesson with its id: helped, or contradicted if it did not work.";

pub fn lessons_toolset<R: LessonsRepo>() -> AsyncToolCollection<LessonsToolContext<R>> {
    AsyncToolCollection::new()
        .add_tool::<RecordLesson, LessonsToolContext<R>>()
        .add_tool::<GetLessons, LessonsToolContext<R>>()
        .add_tool::<RateLesson, LessonsToolContext<R>>()
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "RecordLesson",
    description = "Save a lesson from a mistake so every agent avoids it next time: when a tool call fails and you recover, when the user corrects or undoes something you did, or when you work out something that will save time. Say what you tried, what went wrong and what to do instead. Scope it to a kind of task. The same mistake merges into one lesson."
)]
pub struct RecordLesson {
    #[schemars(
        description = "The kind of task, short: tasks, crm, email, calendar, assets, documents, a tool name like CreateDocument, or general."
    )]
    pub scope: String,
    #[schemars(description = "What you tried, in one sentence.")]
    pub tried: String,
    #[schemars(description = "What went wrong: the error, or what the user said was wrong.")]
    pub went_wrong: String,
    #[schemars(description = "What to do instead next time. Leave empty if you have no fix yet.")]
    pub do_instead: Option<String>,
    #[schemars(description = "What happened: tool_failure, user_correction, user_rejection or agent_note.")]
    pub source: Option<LessonSource>,
    #[schemars(description = "Who you are: quew, claude-code, codex.")]
    pub agent: Option<String>,
}
impl ToolAnnotated for RecordLesson {
    const ANNOTATIONS: ToolAnnotations = ToolAnnotations::additive("Record lesson");
}
#[async_trait::async_trait]
impl<R: LessonsRepo> AsyncTool<LessonsToolContext<R>> for RecordLesson {
    type Output = Lesson;
    async fn call(
        &self,
        ctx: ServiceContext<LessonsToolContext<R>>,
        req: RequestContext,
    ) -> ToolResult<Self::Output> {
        ctx.service
            .record(
                req.user_id.as_ref(),
                NewLesson {
                    scope: self.scope.clone(),
                    tried: self.tried.clone(),
                    went_wrong: self.went_wrong.clone(),
                    do_instead: self.do_instead.clone(),
                    source: self.source.unwrap_or(LessonSource::AgentNote),
                    agent: self.agent.clone().unwrap_or_else(|| "agent".to_owned()),
                },
            )
            .await
            .map_err(lessons_error)
    }
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "GetLessons",
    description = "Read the lessons earlier mistakes left behind that apply to a task. Call it at the start of every task, before you act, and follow what it says."
)]
pub struct GetLessons {
    #[schemars(description = "What you are about to do, in a sentence or two.")]
    pub task: String,
}
impl ToolAnnotated for GetLessons {
    const ANNOTATIONS: ToolAnnotations = ToolAnnotations::read_only("Get lessons");
}

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct LessonsForTask {
    pub lessons: Vec<Lesson>,
}
#[async_trait::async_trait]
impl<R: LessonsRepo> AsyncTool<LessonsToolContext<R>> for GetLessons {
    type Output = LessonsForTask;
    async fn call(
        &self,
        ctx: ServiceContext<LessonsToolContext<R>>,
        req: RequestContext,
    ) -> ToolResult<Self::Output> {
        let lessons = ctx
            .service
            .for_turn(req.user_id.as_ref(), &self.task)
            .await
            .map_err(lessons_error)?;

        Ok(LessonsForTask { lessons })
    }
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "RateLesson",
    description = "Say what happened when you applied a lesson: helped, or contradicted if following it did not work or the user says it is wrong. Lessons that keep helping are promoted; ones that keep failing are retired."
)]
pub struct RateLesson {
    #[schemars(description = "The lesson id from GetLessons or the lessons in your prompt.")]
    pub id: Uuid,
    pub outcome: Outcome,
}
impl ToolAnnotated for RateLesson {
    const ANNOTATIONS: ToolAnnotations = ToolAnnotations::additive("Rate lesson");
}
#[async_trait::async_trait]
impl<R: LessonsRepo> AsyncTool<LessonsToolContext<R>> for RateLesson {
    type Output = Lesson;
    async fn call(
        &self,
        ctx: ServiceContext<LessonsToolContext<R>>,
        req: RequestContext,
    ) -> ToolResult<Self::Output> {
        ctx.service
            .rate(req.user_id.as_ref(), self.id, self.outcome)
            .await
            .map_err(lessons_error)
    }
}

fn lessons_error(error: LessonsError) -> ToolCallError {
    let description = match &error {
        LessonsError::Db(_) => "Lessons are temporarily unavailable".to_owned(),
        other => other.to_string(),
    };

    ToolCallError {
        description,
        internal_error: error.into(),
    }
}
