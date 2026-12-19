//! The broker topics the webhook system subscribes to.
//!
//! One declaration shared by both consumption paths — the durable ingestion
//! consumer (`inbound::kafka_consumer`) and the process-level SSE consumer
//! (`inbound::kafka_stream_consumer`) — so the two can never drift onto
//! different topic sets.

use crate::domain::events::WebhookQuewdEvent;
use agent_mail_events::AgentMailQuewdEvent;
use agent_session::domain::events::AgentSessionLifecycleQuewdEvent;
use agent_trigger::domain::broker_events::AgentSessionQuewdEvent;
use call::domain::notification_events::CallNotificationQuewdEvent;
use channels::domain::broker_events::ChannelQuewdEvent;
use documents::domain::events::DocumentQuewdEvent;
use messages::outbound::broker::MessageQuewdEvent;
use password_events::PasswordQuewdEvent;
use user_events::UserQuewdEvent;

quewd_event_broker::declare_topics!(
    DeclaredQuewdEvent: DocumentQuewdEvent,
    ChannelQuewdEvent,
    CallNotificationQuewdEvent,
    MessageQuewdEvent,
    WebhookQuewdEvent,
    AgentSessionQuewdEvent,
    AgentSessionLifecycleQuewdEvent,
    UserQuewdEvent,
    PasswordQuewdEvent,
    AgentMailQuewdEvent,
);
