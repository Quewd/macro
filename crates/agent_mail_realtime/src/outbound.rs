//! Independent Kafka consumer of `macro.agent_mail`.
//!
//! Every process receives every hint published after it starts: this adapter
//! assigns all partitions without joining a consumer group and commits no
//! offsets. A hint missed while a process restarts is covered by readers
//! re-reading the mailbox when they resubscribe. Like the Soup consumer, it
//! assigns the partitions that exist when it is built; a partition added later
//! is read only after the process restarts.

use std::time::Duration;

use agent_mail_events::AgentMailQuewdEvent;
use kafka_util::{InitialOffset, KafkaEventConsumer, Ungrouped};
use quewd_event_broker::{
    KafkaConsumerAdapter, QuewdEvent as _, QuewdEventCollection, QuewdEventConsumerService,
};
use opentelemetry::trace::TraceContextExt as _;
use rdkafka::message::Message as _;
use rootcause::prelude::{Report, ResultExt as _};

use crate::domain::{MailHint, MailHintConsumer};

/// Maximum time to wait for topic metadata during partition assignment.
const TOPIC_METADATA_TIMEOUT: Duration = Duration::from_secs(10);

type IndependentKafkaConsumer = KafkaConsumerAdapter<Ungrouped, DeclaredQuewdEvent>;
type MailEventConsumer = QuewdEventConsumerService<DeclaredQuewdEvent, IndependentKafkaConsumer>;

quewd_event_broker::declare_topics!(DeclaredQuewdEvent: AgentMailQuewdEvent);

/// Independent consumer of agent mail hints, from the end of every partition.
pub struct AgentMailTopicConsumer {
    consumer: MailEventConsumer,
}

impl AgentMailTopicConsumer {
    /// Create a consumer and assign every current `macro.agent_mail` partition.
    #[tracing::instrument(skip_all, err)]
    pub fn from_env(brokers: &str) -> Result<Self, Report> {
        let consumer = KafkaEventConsumer::<Ungrouped>::from_env(brokers)
            .context("failed to create the agent mail hint consumer")?;
        let consumer =
            IndependentKafkaConsumer::new(consumer, InitialOffset::Latest, TOPIC_METADATA_TIMEOUT)
                .context("failed to assign agent mail topic partitions")?;
        tracing::info!(topics = ?DeclaredQuewdEvent::topics(), "agent mail hint consumer listening");
        Ok(Self {
            consumer: MailEventConsumer::new(consumer),
        })
    }
}

impl MailHintConsumer for AgentMailTopicConsumer {
    /// A record that does not decode (a schema version or event this build
    /// does not know) is skipped: one bad record never stops the hints.
    async fn recv(&self) -> Result<MailHint, Report> {
        loop {
            let message = self
                .consumer
                .recv()
                .await
                .context("failed to receive an agent mail hint")?;
            match message.decode_payload() {
                Ok(DeclaredQuewdEvent::AgentMailQuewdEvent(event)) => {
                    let origin = kafka_util::record_trace_context(message.inner())
                        .map(|context| context.span().span_context().clone());
                    return Ok(MailHint::from_event(&event.event().event, origin));
                }
                Err(error) => {
                    let kafka_message = message.inner();
                    // Display only: the error's Debug form can quote the
                    // payload, which names the agent's address.
                    tracing::warn!(
                        error = %error,
                        partition = kafka_message.partition(),
                        offset = kafka_message.offset(),
                        "skipping an agent mail record that does not decode"
                    );
                }
            }
        }
    }
}
