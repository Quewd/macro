//! One later reminder per turn, on the phone too, never one per message.
//!
//! A turn that ends quietly shows in the app at once and nowhere else. If
//! nobody has looked at it after [`NUDGE_QUIET_PERIOD`], its audience hears
//! about it once ([`NudgeKind::Quiet`]). A turn that is still running but has
//! written nothing for that long has probably stalled; it is reported once
//! too ([`NudgeKind::Stalled`]). Each nudge's id is derived from the session,
//! the kind and the turn, and the notification store ignores an id it has
//! already written, so every replica and every sweep can offer the same
//! nudge and it is still delivered once.

#[cfg(test)]
mod test;

use std::time::Duration;

use quewd_user_id::user_id::MacroUserIdStr;
use quewd_uuid::Uuid;
use model_entity::EntityType;
use model_notifications::{AgentSessionNotificationRef, AgentSessionSettledMetadata};

use super::notifications::{Notify, PlannedNotification};

/// How long a turn sits unseen, or a running turn sits silent, before its
/// one nudge.
pub const NUDGE_QUIET_PERIOD: Duration = Duration::from_secs(30 * 60);

/// Turns older than this are not nudged. Short on purpose: when the service
/// starts (a deploy), only turns from the last hour can be owed, so it never
/// pages a backlog of old turns.
pub const NUDGE_MAX_AGE: Duration = Duration::from_secs(60 * 60);

/// Which reminder a turn is owed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NudgeKind {
    /// The turn ended without a question and nobody has opened it since.
    Quiet,
    /// The turn is still running but has written nothing for the quiet
    /// period.
    Stalled,
}

impl NudgeKind {
    fn stop_reason(self) -> &'static str {
        match self {
            Self::Quiet => AgentSessionSettledMetadata::NUDGE,
            Self::Stalled => AgentSessionSettledMetadata::STALLED,
        }
    }
}

/// A turn that is owed a nudge, as the store found it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NudgeCandidate {
    /// Which reminder.
    pub kind: NudgeKind,
    /// The session, as its notifications name it.
    pub session: AgentSessionNotificationRef,
    /// The turn, for the alert's payload.
    pub turn: u32,
    /// What tells this turn apart from the session's other turns; keys the
    /// nudge's id so each turn is nudged at most once.
    pub turn_key: String,
    /// The agent's last words in the turn, when there are any.
    pub excerpt: Option<String>,
    /// Who has not looked yet.
    pub recipients: Vec<MacroUserIdStr<'static>>,
}

/// The id of one turn's one nudge of one kind.
#[must_use]
pub fn nudge_notification_id(session_id: Uuid, kind: NudgeKind, turn_key: &str) -> Uuid {
    super::notifications::derived_notification_id(&format!(
        "{session_id}:{turn_key}:{}",
        kind.stop_reason()
    ))
}

/// The one alert a candidate is owed, or nothing when nobody is left to tell.
#[must_use]
pub fn plan_nudge(candidate: NudgeCandidate) -> Option<PlannedNotification> {
    if candidate.recipients.is_empty() {
        return None;
    }
    let session_id = candidate.session.session_id;
    Some(PlannedNotification::Settled(Notify {
        notification_id: nudge_notification_id(session_id, candidate.kind, &candidate.turn_key),
        entity: EntityType::AgentSession.with_entity_string(session_id.to_string()),
        secondary_entity: None,
        recipients: candidate.recipients,
        metadata: AgentSessionSettledMetadata {
            session: candidate.session,
            turn: candidate.turn,
            actor: None,
            stop_reason: candidate.kind.stop_reason().to_owned(),
            excerpt: candidate.excerpt,
        },
    }))
}
