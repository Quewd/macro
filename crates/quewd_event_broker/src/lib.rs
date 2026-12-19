#![deny(missing_docs)]
//! Event broker that publishes events to Kafka via a ports-and-adapters design.
//!
//! The [`domain`] layer defines typed event envelopes, per-topic
//! [`TopicEvent`](domain::models::TopicEvent) enums, the
//! [`QuewdEvent`](domain::models::QuewdEvent) event abstraction, the inbound
//! [`QuewdEventBroker`](domain::ports::QuewdEventBroker) API, the outbound
//! [`EventPublisher`](domain::ports::EventPublisher) and
//! [`Spawner`](domain::ports::Spawner) ports, the producing
//! [`QuewdEventBrokerService`](domain::service::QuewdEventBrokerService), and the
//! typed [`QuewdEventConsumerService`](domain::service::QuewdEventConsumerService),
//! which receives messages through the [`EventConsumer`](domain::ports::EventConsumer) port.
//! Kafka topic definitions live in the `macro_event_topics` crate. Shared Kafka
//! producer and consumer transports live in `kafka_util`, while the [`outbound`]
//! layer provides Kafka and Tokio adapters for the domain ports.

/// Domain layer: models, ports, and service.
pub mod domain;

pub use agent_correlation::AgentVerb;
#[doc(hidden)]
pub use uuid::Uuid as EventUuid;

pub use domain::models::{Event, EventBrokerError, QuewdEvent, MessageWrapper, TopicEvent};
pub use quewd_event_topics::{
    QuewdChannelsTopic, QuewdDocumentsTopic, QuewdEmailTopic, QuewdExampleTopic,
    QuewdProjectsTopic, Topic,
};

pub use domain::ports::{
    EventConsumer, EventPublisher, QuewdEventBroker, QuewdEventCollection, MessageParts, Spawner,
};
pub use domain::service::{
    QuewdEventBrokerService, QuewdEventConsumerService, NoopQuewdEventBroker,
};
#[cfg(feature = "outbound")]
pub use outbound::{
    kafka_event_consumer::KafkaConsumerAdapter, kafka_event_publisher::KafkaEventPublisher,
    spawner::GlobalSpawner,
};

/// Outbound adapters for the quewd event broker's required ports.
#[cfg(feature = "outbound")]
pub mod outbound;
