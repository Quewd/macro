//! The kind of search entity a broker event acts on: the `entity_type` tag of
//! the consumer's metrics, derived from the decoded event or its topic, never
//! from an id.

use quewd_event_broker::{QuewdEvent, Topic as _, TopicEvent};
use strum::IntoEnumIterator as _;

use super::DeclaredQuewdEvent;

/// One per subscribed topic.
#[derive(Debug, Clone, Copy, PartialEq, Eq, strum::IntoStaticStr, strum::EnumIter)]
#[strum(serialize_all = "snake_case")]
pub(super) enum EntityType {
    AgentSession,
    CalendarEvent,
    Call,
    Channel,
    Chat,
    Document,
    Email,
    Message,
    Project,
    Property,
}

/// The topic events of type `E` arrive on.
fn topic_of<E: QuewdEvent>() -> &'static str {
    <<E as QuewdEvent>::EventPayload as TopicEvent>::Topic::TOPIC_STR
}

impl EntityType {
    pub(super) fn of(event: &DeclaredQuewdEvent) -> Self {
        match event {
            DeclaredQuewdEvent::AgentSessionLifecycleQuewdEvent(_) => Self::AgentSession,
            DeclaredQuewdEvent::CalendarQuewdEvent(_) => Self::CalendarEvent,
            DeclaredQuewdEvent::CallQuewdEvent(_) => Self::Call,
            DeclaredQuewdEvent::ChannelQuewdEvent(_) => Self::Channel,
            DeclaredQuewdEvent::ChatQuewdEvent(_) => Self::Chat,
            DeclaredQuewdEvent::DocumentQuewdEvent(_) => Self::Document,
            DeclaredQuewdEvent::EmailQuewdEvent(_) => Self::Email,
            DeclaredQuewdEvent::MessageQuewdEvent(_) => Self::Message,
            DeclaredQuewdEvent::ProjectQuewdEvent(_) => Self::Project,
            DeclaredQuewdEvent::PropertyQuewdEvent(_) => Self::Property,
        }
    }

    /// The entity type of a subscribed topic's events.
    pub(super) fn from_topic(topic: &str) -> Option<Self> {
        Self::iter().find(|entity_type| entity_type.topic() == topic)
    }

    fn topic(self) -> &'static str {
        use ::agent_session::domain::events::AgentSessionLifecycleQuewdEvent;
        use ::call::domain::events::CallQuewdEvent;
        use ::chat::domain::events::ChatQuewdEvent;
        use ::email::domain::events::EmailQuewdEvent;
        use calendar_events::domain::events::CalendarQuewdEvent;
        use channels::domain::broker_events::ChannelQuewdEvent;
        use documents::domain::events::DocumentQuewdEvent;
        use messages::outbound::broker::MessageQuewdEvent;
        use projects::domain::events::ProjectQuewdEvent;
        use properties::domain::events::PropertyQuewdEvent;

        match self {
            Self::AgentSession => topic_of::<AgentSessionLifecycleQuewdEvent>(),
            Self::CalendarEvent => topic_of::<CalendarQuewdEvent>(),
            Self::Call => topic_of::<CallQuewdEvent>(),
            Self::Channel => topic_of::<ChannelQuewdEvent>(),
            Self::Chat => topic_of::<ChatQuewdEvent>(),
            Self::Document => topic_of::<DocumentQuewdEvent>(),
            Self::Email => topic_of::<EmailQuewdEvent>(),
            Self::Message => topic_of::<MessageQuewdEvent>(),
            Self::Project => topic_of::<ProjectQuewdEvent>(),
            Self::Property => topic_of::<PropertyQuewdEvent>(),
        }
    }

    pub(super) fn as_str(self) -> &'static str {
        self.into()
    }
}
