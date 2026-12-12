//! Routines' `app` trigger: apps' changes become routine events. Apps that
//! push (Stripe) are kept in `app_webhook_deliveries` by the public route
//! and admitted here within seconds; the others are polled every five
//! minutes through each owner's own connection. Only apps an enabled
//! routine watches are polled.

use std::sync::Arc;
use std::time::Duration;

use connectors::app_webhooks::{AppToolAccess, AppWebhookStore, AppWebhooks};
use quewd_user_id::user_id::MacroUserIdStr;
use rootcause::Report;
use scheduled_action::domain::app_polling::{AppLister, AppPollStore, AppPoller};
use scheduled_action::domain::event_runs::{EventIngestion, EventIngestionResult};
use scheduled_action::domain::event_trigger::{AppEventReceived, EventPayload, IncomingEvent};
use serde_json::Value;
use tokio_util::sync::CancellationToken;

#[cfg(test)]
mod test;

/// How often watched apps are polled.
const POLL_EVERY: Duration = Duration::from_secs(300);
/// How often pushed deliveries are admitted.
const ADMIT_EVERY: Duration = Duration::from_secs(10);
/// Deliveries admitted per pass.
const ADMIT_PAGE: i64 = 50;

/// Polling lists through the webhooks service: it lists an app's items
/// through the owner's connection, or makes sure a pushing app's webhook
/// is registered and lists nothing.
pub(super) struct WebhookLister<St, C>(pub Arc<AppWebhooks<St, C>>);

impl<St: AppWebhookStore, C: AppToolAccess> AppLister for WebhookLister<St, C> {
    async fn list(
        &self,
        owner: &MacroUserIdStr<'static>,
        app: &str,
    ) -> Result<Option<Value>, Report> {
        self.0.poll(owner, app).await
    }
}

/// Admit the deliveries routine admission has not taken yet. One that
/// cannot be admitted now waits, backing off, so it never holds up the
/// ones behind it; its event id was fixed when it arrived, so admitting it
/// twice adds no second run.
pub(super) async fn admit_deliveries<St, C, I>(
    webhooks: &AppWebhooks<St, C>,
    ingestion: &I,
) -> Result<usize, Report>
where
    St: AppWebhookStore,
    C: AppToolAccess,
    I: EventIngestion,
{
    let mut admitted = 0;
    for delivery in webhooks.pending(ADMIT_PAGE).await? {
        let event = IncomingEvent {
            event_id: delivery.event_id,
            schema_version: 1,
            routine_id: None,
            payload: EventPayload::App(AppEventReceived {
                owner: delivery.owner,
                app: delivery.app,
                kind: delivery.event.kind,
                item_id: delivery.event.item_id,
                title: delivery.event.title,
                updated_at: delivery.event.updated_at,
                payload: delivery.event.payload,
            }),
        };
        match ingestion.ingest(&event).await {
            Ok(EventIngestionResult::Admitted { .. }) => admitted += 1,
            Ok(EventIngestionResult::Rejected(reason)) => {
                tracing::warn!(?reason, "a pushed app event was rejected by admission");
            }
            Err(error) => {
                tracing::warn!(error = ?error, "admitting a pushed app event failed; trying again later");
                webhooks
                    .failed(delivery.endpoint_id, &delivery.event.delivery_id)
                    .await?;
                continue;
            }
        }
        webhooks
            .admitted(delivery.endpoint_id, &delivery.event.delivery_id)
            .await?;
    }
    Ok(admitted)
}

/// One polling round: drop the webhooks nothing watches any more, forget
/// old deliveries, then look at every watched app.
pub(super) async fn poll_round<S, St, C, I>(
    poller: &AppPoller<S, WebhookLister<St, C>, I>,
    webhooks: &AppWebhooks<St, C>,
) where
    S: AppPollStore,
    St: AppWebhookStore,
    C: AppToolAccess,
    I: EventIngestion,
{
    match poller.store().watched().await {
        Ok(watched) => {
            if let Err(error) = webhooks.retire(&watched).await {
                tracing::warn!(error = ?error, "removing unwatched app webhooks failed");
            }
        }
        Err(error) => tracing::warn!(error = ?error, "reading watched apps failed"),
    }
    if let Err(error) = webhooks.purge().await {
        tracing::warn!(error = ?error, "forgetting old app deliveries failed");
    }
    match poller.round().await {
        Ok(round) if round.watched > 0 => tracing::info!(
            watched = round.watched,
            admitted = round.admitted,
            failed = round.failed,
            "polled apps for routines"
        ),
        Ok(_) => {}
        Err(error) => tracing::warn!(error = ?error, "polling apps for routines failed"),
    }
}

/// Poll every [`POLL_EVERY`] and admit deliveries every [`ADMIT_EVERY`]
/// until `stop`. The two run side by side, so a slow poll never delays a
/// pushed event.
pub(super) async fn run<S, St, C, I>(
    poller: AppPoller<S, WebhookLister<St, C>, I>,
    webhooks: Arc<AppWebhooks<St, C>>,
    ingestion: I,
    stop: CancellationToken,
) where
    S: AppPollStore,
    St: AppWebhookStore,
    C: AppToolAccess,
    I: EventIngestion,
{
    let admitting = async {
        let mut admit = tokio::time::interval(ADMIT_EVERY);
        admit.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tokio::select! {
                biased;
                _ = stop.cancelled() => return,
                _ = admit.tick() => {
                    if let Err(error) = admit_deliveries(&webhooks, &ingestion).await {
                        tracing::warn!(error = ?error, "admitting pushed app events failed");
                    }
                }
            }
        }
    };
    let polling = async {
        let mut poll = tokio::time::interval(POLL_EVERY);
        poll.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tokio::select! {
                biased;
                _ = stop.cancelled() => return,
                _ = poll.tick() => poll_round(&poller, &webhooks).await,
            }
        }
    };
    tokio::join!(admitting, polling);
}
