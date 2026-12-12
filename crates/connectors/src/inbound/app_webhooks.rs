//! The public route vendors deliver webhook events to. Mount outside
//! authentication: a delivery proves itself by its signature.

use std::future::Future;
use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::post;
use quewd_uuid::Uuid;
use rootcause::Report;

use crate::domain::app_webhooks::{AppWebhookStore, AppWebhooks, Delivery, WEBHOOK_PATH};
use crate::domain::service::McpConnectionsService;

#[cfg(test)]
mod test;

/// Stripe's events are small; anything larger is not one.
const MAX_BODY_BYTES: usize = 256 * 1024;

/// Takes one delivery to one of our endpoints.
pub trait DeliveryReceiver: Send + Sync + 'static {
    /// See [`AppWebhooks::deliver`].
    fn deliver(
        &self,
        endpoint_id: Uuid,
        signature: Option<&str>,
        body: &[u8],
        now: i64,
    ) -> impl Future<Output = Result<Delivery, Report>> + Send;
}

impl<St: AppWebhookStore, C: McpConnectionsService> DeliveryReceiver for AppWebhooks<St, C> {
    async fn deliver(
        &self,
        endpoint_id: Uuid,
        signature: Option<&str>,
        body: &[u8],
        now: i64,
    ) -> Result<Delivery, Report> {
        AppWebhooks::deliver(self, endpoint_id, signature, body, now).await
    }
}

/// `POST /connectors/webhooks/{endpoint_id}`.
pub fn app_webhooks_router<R: DeliveryReceiver, Global>(receiver: Arc<R>) -> Router<Global>
where
    Global: Send + Sync,
{
    Router::new()
        .route(WEBHOOK_PATH, post(deliver::<R>))
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .with_state(receiver)
}

async fn deliver<R: DeliveryReceiver>(
    State(receiver): State<Arc<R>>,
    Path(endpoint_id): Path<Uuid>,
    headers: HeaderMap,
    body: Bytes,
) -> StatusCode {
    let signature = headers
        .get("stripe-signature")
        .and_then(|value| value.to_str().ok());
    let now = chrono::Utc::now().timestamp();
    match receiver.deliver(endpoint_id, signature, &body, now).await {
        // A retry is answered like the first delivery, so the vendor stops.
        Ok(Delivery::Accepted | Delivery::Duplicate) => StatusCode::OK,
        Ok(Delivery::Refused) => StatusCode::BAD_REQUEST,
        Err(error) => {
            tracing::error!(error = ?error, "keeping a webhook delivery failed; the vendor will retry");
            StatusCode::INTERNAL_SERVER_ERROR
        }
    }
}
