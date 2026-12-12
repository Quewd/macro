//! PayPal's webhook. PayPal verifies its own signature; the subscription (or
//! one-time marketplace order) the event names is then read back from PayPal
//! and applied. A failure answers
//! 5xx so PayPal redelivers.

use axum::{
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};

use crate::api::context::ApiContext;
use crate::service::marketplace_orders::OrderError;
use crate::service::paypal_billing::{PayPalBillingError, WebhookSignature};

fn header(headers: &HeaderMap, name: &str) -> String {
    headers
        .get(name)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_owned()
}

/// Verifies and applies one PayPal event.
#[tracing::instrument(skip_all)]
pub(crate) async fn handler(
    State(ctx): State<ApiContext>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let Some(paypal) = ctx.paypal.as_ref() else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(body) = std::str::from_utf8(&body) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let signature = WebhookSignature {
        auth_algo: header(&headers, "paypal-auth-algo"),
        cert_url: header(&headers, "paypal-cert-url"),
        transmission_id: header(&headers, "paypal-transmission-id"),
        transmission_sig: header(&headers, "paypal-transmission-sig"),
        transmission_time: header(&headers, "paypal-transmission-time"),
    };
    // One-time marketplace orders and subscriptions share the webhook.
    if crate::service::marketplace_orders::is_order_event(body) {
        return match paypal
            .orders
            .webhook(&signature, body, chrono::Utc::now())
            .await
        {
            Ok(()) => StatusCode::OK.into_response(),
            Err(OrderError::InvalidSignature) => StatusCode::BAD_REQUEST.into_response(),
            // A payment that does not match its order is logged where it is
            // found; redelivering would not change it.
            Err(OrderError::Invalid(_)) => StatusCode::OK.into_response(),
            Err(error) => {
                tracing::error!(error = ?error, "paypal order webhook failed; paypal will redeliver");
                StatusCode::SERVICE_UNAVAILABLE.into_response()
            }
        };
    }
    match paypal
        .billing
        .webhook(&signature, body, chrono::Utc::now())
        .await
    {
        Ok(()) => StatusCode::OK.into_response(),
        Err(PayPalBillingError::InvalidSignature) => StatusCode::BAD_REQUEST.into_response(),
        Err(error) => {
            tracing::error!(error = ?error, "paypal webhook failed; paypal will redeliver");
            StatusCode::SERVICE_UNAVAILABLE.into_response()
        }
    }
}
