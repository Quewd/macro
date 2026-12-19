//! Durable record of a turn running in a channel thread.
//!
//! A direct conversation's turns are journaled (`conversation_turns`). A
//! prompt that arrives any other way (an `@` mention in a channel, say) keeps
//! its running turn, and the pending reply it must settle, only in the memory
//! of the replica that dispatched it. When that replica is lost, nothing knew
//! the reply was waiting and it stayed on "working" forever. This record
//! outlives the replica: recovery resumes the turn, or settles the reply.

use agent_runtime_protocol::domain::action::AgentActionId;
use agent_session::domain::{
    error::Result,
    model::{AgentSessionId, StoredQueuedAction},
};

use super::queue::InFlightTurn;

/// A dispatched (or about to be resumed) thread turn.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct InFlightRecord {
    /// The attempt's action id, the record's key.
    pub action_id: AgentActionId,
    /// The session running it.
    pub session_id: AgentSessionId,
    /// What was asked, as it was queued.
    pub entry: StoredQueuedAction,
    /// What the replica remembered of the turn: the reply to settle.
    #[serde(rename = "in_flight")]
    pub turn: InFlightTurn,
    /// Automatic resumes so far; see `MAX_AUTO_RESUMES`.
    pub resume_attempts: i16,
    /// False for a resume still waiting to be dispatched.
    pub dispatched: bool,
}

/// Persistence mechanics only; recovery decisions stay in the harness.
#[async_trait::async_trait]
pub trait InFlightTurnStore: Send + Sync + 'static {
    /// Save or replace the record of `record.action_id`.
    async fn put(&self, record: &InFlightRecord) -> Result<()>;
    /// Read one record.
    async fn get(&self, action: AgentActionId) -> Result<Option<InFlightRecord>>;
    /// Forget a turn that ended.
    async fn delete(&self, action: AgentActionId) -> Result<()>;
    /// Dispatched turns nothing has touched for 30 seconds, and resumes still
    /// undispatched after 5 minutes, oldest first.
    async fn stalled(&self, limit: u16) -> Result<Vec<InFlightRecord>>;
    /// Remove and return a record, once, for the one replica that recovers
    /// it. Refused while a draining replica that still heartbeats manages
    /// the session: it may be finishing the turn.
    async fn take(&self, action: AgentActionId) -> Result<Option<InFlightRecord>>;
}
