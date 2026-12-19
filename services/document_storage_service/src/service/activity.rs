//! Composition root for the activity consumer.
//!
//! DSS is the one place that legitimately knows every domain, so it declares
//! which topics feed activity and dispatches each decoded event to the
//! owning domain's mapping. All semantics live in the domain crates; all
//! machinery lives in the `activity` crate. These arms are pure wiring.

use activity::Ingest;
use agent_session::domain::events::AgentSessionLifecycleQuewdEvent;
use call::domain::events::CallQuewdEvent;
use channels::domain::broker_events::ChannelQuewdEvent;
use chat::domain::events::ChatQuewdEvent;
use databases::domain::events::DatabaseQuewdEvent;
use documents_hex::domain::events::DocumentQuewdEvent;
use email::domain::events::EmailQuewdEvent;
use forms::domain::events::FormQuewdEvent;
use initiative::domain::events::InitiativeQuewdEvent;
use quewd_event_broker::QuewdEvent as _;
use messages::outbound::broker::MessageQuewdEvent;
use password_events::PasswordQuewdEvent;
use projects_hex::domain::events::ProjectQuewdEvent;
use properties::domain::events::PropertyQuewdEvent;
use time_tracking::domain::events::TimeEntryQuewdEvent;

#[allow(clippy::enum_variant_names)]
mod source {
    use super::*;

    quewd_event_broker::declare_topics!(
        ActivitySourceEvent:
            DocumentQuewdEvent,
            ChannelQuewdEvent,
            MessageQuewdEvent,
            ChatQuewdEvent,
            ProjectQuewdEvent,
            EmailQuewdEvent,
            PropertyQuewdEvent,
            CallQuewdEvent,
            InitiativeQuewdEvent,
            DatabaseQuewdEvent,
            FormQuewdEvent,
            AgentSessionLifecycleQuewdEvent,
            TimeEntryQuewdEvent,
            PasswordQuewdEvent,
    );
}
pub(crate) use source::ActivitySourceEvent;

mod timeline;
pub(crate) use timeline::TimelinePublisher;

/// Dispatches each event to its owning domain. Document editing sessions use
/// the shared inactivity store; all classification and debounce policy stays
/// in the documents domain.
pub(crate) async fn ingest(
    event: ActivitySourceEvent,
    editing_activity: &impl documents_hex::domain::ports::EditingActivityStore,
) -> Ingest {
    fn arm<E: activity::ActivitySource>(envelope: &quewd_event_broker::Event<E>) -> Ingest {
        envelope.event.ingest(envelope.event_id)
    }

    let correlation = event.agent_correlation_id();
    agent_correlation::context::scope(correlation, async {
        match event {
            ActivitySourceEvent::DocumentQuewdEvent(e) => {
                let envelope = e.event();
                documents_hex::domain::activity::ingest_with_editing_sessions(
                    &envelope.event,
                    envelope.event_id,
                    editing_activity,
                )
                .await
            }
            ActivitySourceEvent::ChannelQuewdEvent(e) => arm(e.event()),
            ActivitySourceEvent::MessageQuewdEvent(e) => {
                let envelope = e.event();
                channels::domain::activity::ingest_message_event(envelope.event_id, &envelope.event)
            }
            ActivitySourceEvent::ChatQuewdEvent(e) => arm(e.event()),
            ActivitySourceEvent::ProjectQuewdEvent(e) => arm(e.event()),
            ActivitySourceEvent::EmailQuewdEvent(e) => arm(e.event()),
            ActivitySourceEvent::PropertyQuewdEvent(e) => arm(e.event()),
            ActivitySourceEvent::CallQuewdEvent(e) => arm(e.event()),
            ActivitySourceEvent::InitiativeQuewdEvent(e) => arm(e.event()),
            ActivitySourceEvent::DatabaseQuewdEvent(e) => arm(e.event()),
            ActivitySourceEvent::FormQuewdEvent(event) => arm(event.event()),
            ActivitySourceEvent::AgentSessionLifecycleQuewdEvent(event) => arm(event.event()),
            ActivitySourceEvent::TimeEntryQuewdEvent(event) => arm(event.event()),
            ActivitySourceEvent::PasswordQuewdEvent(event) => {
                let envelope = event.event();
                channels::domain::activity::ingest_password_event(
                    envelope.event_id,
                    &envelope.event,
                )
            }
        }
    })
    .await
}

pub(crate) use activity::outbound::entity_access_audience::EntityAccessActivityAudience;
