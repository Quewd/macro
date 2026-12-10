//! What the in-process agent learns from its own turns: a failed tool call,
//! or the owner declining one, becomes a lesson; each turn reads the lessons
//! that apply to what was asked.

use ai_tools::lessons::PgLessonsService;
use lessons::domain::rank;
use quewd_user_id::user_id::MacroUserIdStr;

/// The agent name lessons from this runtime carry.
const AGENT: &str = "quew";

/// What the gate says when the owner declined a held call
/// (`agent_egress::domain::approval::refusal`).
const DECLINED: &str = "declined this call";

/// Records what went wrong in a turn, for the owner who ran it.
#[derive(Clone)]
pub(super) struct Learner {
    service: PgLessonsService,
    owner: MacroUserIdStr<'static>,
}

impl Learner {
    pub(super) fn new(service: PgLessonsService, owner: MacroUserIdStr<'static>) -> Self {
        Self { service, owner }
    }

    /// A tool call failed. A lesson that cannot be saved never fails the turn.
    pub(super) async fn failed(&self, tool: &str, arguments: &serde_json::Value, error: &str) {
        if let Err(error) = self
            .service
            .record_tool_failure(self.owner.as_ref(), AGENT, tool, arguments, error)
            .await
        {
            tracing::warn!(error = ?error, tool, "could not record a lesson from a failed tool call");
        }
    }

    /// The gate refused a call. Only the owner declining teaches anything; a
    /// refusal for scope or a cancelled turn is not the owner's judgement.
    pub(super) async fn refused(&self, tool: &str, arguments: &serde_json::Value, reason: &str) {
        if !reason.contains(DECLINED) {
            return;
        }
        if let Err(error) = self
            .service
            .record_rejection(self.owner.as_ref(), AGENT, tool, arguments)
            .await
        {
            tracing::warn!(error = ?error, tool, "could not record a lesson from a declined call");
        }
    }

    /// The owner rejected the result of a reviewed call (an email draft, a
    /// calendar invite).
    pub(super) async fn rejected(&self, tool: &str, arguments: &serde_json::Value) {
        if let Err(error) = self
            .service
            .record_rejection(self.owner.as_ref(), AGENT, tool, arguments)
            .await
        {
            tracing::warn!(error = ?error, tool, "could not record a lesson from a rejected result");
        }
    }
}

/// The prompt block for a turn: the standing rule, and the lessons that apply
/// to what was asked. The standing rule is carried even if the lessons cannot
/// be read, so the agent still records what it learns.
pub(super) async fn prompt_block(
    service: &PgLessonsService,
    owner: &MacroUserIdStr<'static>,
    asked: &str,
) -> String {
    match service.for_turn(owner.as_ref(), asked).await {
        Ok(lessons) => rank::render_block(&lessons),
        Err(error) => {
            tracing::warn!(error = ?error, %owner, "failed to load lessons; running without them");
            rank::render_block(&[])
        }
    }
}
