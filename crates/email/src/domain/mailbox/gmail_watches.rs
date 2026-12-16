//! Keeps Gmail inboxes fresh: registers each inbox's watch, and polls the
//! inboxes Google does not notify.
//!
//! A poll reads the mailbox's current cursor and queues it as the same work a
//! push notification queues, so history processing has one entry point and an
//! unchanged mailbox costs one profile read.

use super::MailboxError;
use super::gmail_push::GmailPushQueue;
use super::schedule::{POLL_INTERVALS, PollIntervals};
use chrono::{DateTime, Utc};
use email_api_client::domain::models::{EmailApiError, SyncCursor};
use uuid::Uuid;

#[cfg(test)]
mod test;

/// Inboxes taken per cycle.
const BATCH: u8 = 20;

/// When an inbox's upkeep is due again, in seconds.
#[derive(Debug, Clone, Copy)]
pub struct WatchSchedule {
    pub polls: PollIntervals,
    /// After Google accepted the watch. It lapses after 7 days; Google asks
    /// for a daily renewal.
    pub renewal: u32,
    /// After Google refused it.
    pub retry: u32,
}

pub(crate) const WATCH_SCHEDULE: WatchSchedule = WatchSchedule {
    polls: POLL_INTERVALS,
    renewal: 24 * 60 * 60,
    retry: 60 * 60,
};

/// An inbox claimed for upkeep.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DueGmailInbox {
    pub link_id: Uuid,
    /// Whether its watch is due for registration, beside the poll.
    pub register: bool,
}

pub trait GmailWatchRepository: Send + Sync + 'static {
    /// Takes up to `limit` connected inboxes that are due and puts their next
    /// poll and registration back, so an interrupted cycle is simply retried.
    fn claim_due(
        &self,
        limit: u8,
        schedule: WatchSchedule,
    ) -> impl Future<Output = Result<Vec<DueGmailInbox>, MailboxError>> + Send;
    /// Records that Google notifies the inbox until `expires_at`.
    fn registered(
        &self,
        link: Uuid,
        expires_at: DateTime<Utc>,
        schedule: WatchSchedule,
    ) -> impl Future<Output = Result<(), MailboxError>> + Send;
    /// Records why the last registration was refused. An earlier watch keeps
    /// its own expiry: it still notifies until then.
    fn refused(
        &self,
        link: Uuid,
        reason: &str,
    ) -> impl Future<Output = Result<(), MailboxError>> + Send;
}

pub trait GmailWatchGateway: Send + Sync + 'static {
    /// Registers or renews the inbox's watch and returns when it lapses.
    fn register(
        &self,
        link: Uuid,
    ) -> impl Future<Output = Result<DateTime<Utc>, EmailApiError>> + Send;
    fn current_cursor(
        &self,
        link: Uuid,
    ) -> impl Future<Output = Result<SyncCursor, EmailApiError>> + Send;
}

pub struct GmailWatchService<R, G, Q> {
    repository: R,
    gateway: G,
    queue: Q,
}

impl<R, G, Q> GmailWatchService<R, G, Q> {
    pub fn new(repository: R, gateway: G, queue: Q) -> Self {
        Self {
            repository,
            gateway,
            queue,
        }
    }
}

impl<R: GmailWatchRepository, G: GmailWatchGateway, Q: GmailPushQueue> GmailWatchService<R, G, Q> {
    /// Runs one batch of upkeep and answers whether there was any. One inbox's
    /// failure never holds up the others.
    pub async fn execute_once(&self) -> Result<bool, MailboxError> {
        let due = self.repository.claim_due(BATCH, WATCH_SCHEDULE).await?;
        for inbox in &due {
            if inbox.register
                && let Err(error) = self.register(inbox.link_id).await
            {
                tracing::warn!(link_id = %inbox.link_id, %error, "failed to record a Gmail watch");
            }
            self.poll(inbox.link_id).await;
        }
        Ok(!due.is_empty())
    }

    async fn register(&self, link: Uuid) -> Result<(), MailboxError> {
        match self.gateway.register(link).await {
            Ok(expires_at) => {
                self.repository
                    .registered(link, expires_at, WATCH_SCHEDULE)
                    .await
            }
            Err(error) => {
                tracing::warn!(link_id = %link, %error, "Gmail watch refused; polling the inbox instead");
                self.repository.refused(link, &error.to_string()).await
            }
        }
    }

    /// A revoked grant is recorded by the token source as it refuses the
    /// token, which also takes the inbox out of later claims.
    async fn poll(&self, link: Uuid) {
        let cursor = match self.gateway.current_cursor(link).await {
            Ok(cursor) => cursor,
            Err(error) => {
                tracing::debug!(link_id = %link, %error, "Gmail poll deferred");
                return;
            }
        };
        let Ok(history_id) = cursor.as_str().parse() else {
            tracing::error!(link_id = %link, "Gmail returned a cursor that is not a history id");
            return;
        };
        if let Err(error) = self.queue.notify(link, history_id).await {
            tracing::error!(link_id = %link, ?error, "failed to queue a polled Gmail inbox");
        }
    }
}
