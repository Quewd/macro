use std::sync::Arc;

use quewd_event_broker::{GlobalSpawner, KafkaEventPublisher, QuewdEventBrokerService};

pub type PollerEventBroker = QuewdEventBrokerService<KafkaEventPublisher, GlobalSpawner>;

#[derive(Clone)]
pub struct Context {
    pub db: sqlx::Pool<sqlx::Postgres>,
    pub macro_event_broker: PollerEventBroker,
    pub sqs_client: Arc<sqs_client::SQS>,
}
