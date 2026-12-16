//! Gmail watch registration and cursor reads for watch upkeep.

use crate::outbound::email_api::GmailApi;
use chrono::{DateTime, Utc};
use email::domain::mailbox::gmail_watches::GmailWatchGateway;
use email_api_client::domain::models::{EmailApiError, SyncCursor};
use uuid::Uuid;

pub struct GmailWatches(pub GmailApi);

impl GmailWatchGateway for GmailWatches {
    async fn register(&self, link: Uuid) -> Result<DateTime<Utc>, EmailApiError> {
        self.0
            .register_subscription(link)
            .await
            .map(|subscription| subscription.expires_at)
    }

    async fn current_cursor(&self, link: Uuid) -> Result<SyncCursor, EmailApiError> {
        self.0.current_cursor(link).await
    }
}
