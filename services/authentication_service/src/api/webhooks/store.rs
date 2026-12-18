//! The stores' own notifications: App Store Server Notifications v2 and
//! Google Play Real-time Developer Notifications (Pub/Sub push).
//!
//! Nothing in a notification is believed as sent. Apple's payload is
//! verified against its certificate chain; Google's push must carry Google's
//! OIDC token, and the purchase it names is read back from Google. A failure
//! to apply answers 5xx so the store redelivers; a notification that can
//! never apply (another app, unknown account or product) answers 200.

use axum::{
    Router,
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode, header::AUTHORIZATION},
    response::{IntoResponse, Response},
    routing::post,
};
use chrono::Utc;
use serde::Deserialize;

use crate::api::context::ApiContext;
use crate::api::user::store::{StoreRouteError, runtime};
use crate::domain::store_purchases::{Platform, ProductKind, PurchaseFacts, StoreState};
use crate::outbound::google_play::{PushMessage, Rtdn, parse_push};

pub fn router() -> Router<ApiContext> {
    Router::new()
        .route("/apple", post(apple))
        .route("/google", post(google))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppleBody {
    signed_payload: String,
}

/// What a notification's outcome means to the store that sent it.
fn answer(result: Result<(), StoreRouteError>) -> Response {
    match result {
        Ok(()) => StatusCode::OK.into_response(),
        Err(StoreRouteError::Off) => StatusCode::NOT_FOUND.into_response(),
        // Redelivering cannot change these.
        Err(StoreRouteError::Refused(refusal)) => {
            tracing::warn!(refusal = %refusal, "store notification refused");
            StatusCode::OK.into_response()
        }
        Err(StoreRouteError::BadProof) => StatusCode::BAD_REQUEST.into_response(),
        Err(error) => {
            tracing::error!(error = ?error, "store notification failed; the store will redeliver");
            StatusCode::SERVICE_UNAVAILABLE.into_response()
        }
    }
}

/// App Store Server Notifications v2.
#[tracing::instrument(skip_all)]
pub(crate) async fn apple(State(ctx): State<ApiContext>, body: Bytes) -> Response {
    answer(apply_apple(&ctx, &body).await)
}

async fn apply_apple(ctx: &ApiContext, body: &[u8]) -> Result<(), StoreRouteError> {
    let store = runtime(ctx)?;
    let body: AppleBody = serde_json::from_slice(body).map_err(|_| StoreRouteError::BadProof)?;
    let now = Utc::now();
    let (id, facts) = store.apple.notification(&body.signed_payload, now)?;
    store
        .billing
        .apply_notification(&id, &facts, now)
        .await
        .map_err(StoreRouteError::from)?;
    Ok(())
}

/// Google Play Real-time Developer Notifications.
#[tracing::instrument(skip_all)]
pub(crate) async fn google(
    State(ctx): State<ApiContext>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    answer(apply_google(&ctx, &headers, &body).await)
}

async fn apply_google(
    ctx: &ApiContext,
    headers: &HeaderMap,
    body: &[u8],
) -> Result<(), StoreRouteError> {
    let store = runtime(ctx)?;
    let google = store.google.as_ref().ok_or(StoreRouteError::Off)?;
    let authorization = headers
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    google
        .verify_push(authorization)
        .await
        .map_err(|_| StoreRouteError::BadProof)?;
    let PushMessage { id, rtdn, .. } =
        parse_push(body, google.package_name()).map_err(|_| StoreRouteError::BadProof)?;
    let now = Utc::now();
    let facts: PurchaseFacts = match rtdn {
        Rtdn::Test => return Ok(()),
        Rtdn::Subscription {
            purchase_token,
            product_id: _,
        } => google.subscription(&purchase_token, now).await?,
        Rtdn::OneTime {
            purchase_token,
            product_id,
        } => google.product(&product_id, &purchase_token, now).await?,
        Rtdn::Voided {
            purchase_token,
            product_type: _,
        } => {
            // A voided purchase is one we already stored, or none of ours.
            let Some(stored) = store
                .billing
                .lookup(Platform::Google, &purchase_token)
                .await
                .map_err(StoreRouteError::from)?
            else {
                return Ok(());
            };
            let mut facts = match store.billing.products().kind(&stored.product_id) {
                Some(ProductKind::Credits(_)) => {
                    google
                        .product(&stored.product_id, &purchase_token, now)
                        .await?
                }
                _ => google.subscription(&purchase_token, now).await?,
            };
            facts.state = StoreState::Refunded;
            facts
        }
    };
    match store.billing.apply_notification(&id, &facts, now).await {
        Ok(_) => Ok(()),
        Err(error) => Err(StoreRouteError::from(error)),
    }
}
