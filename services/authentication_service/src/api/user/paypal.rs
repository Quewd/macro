//! The caller's PayPal subscription: apply it on return from PayPal's
//! approval page, and cancel it.

use axum::{Json, extract::State};
use quewd_authorization::{MacroAuthorizationExtractor, UserOrInternal};
use quewd_service_urls::PayPalApiUrl;
use model::response::ErrorResponse;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::api::context::{ApiContext, AuthorizationService};
use crate::api::user::stripe::StripeOperationError;
use crate::domain::paypal_subscriptions::Decision;
use crate::service::paypal_billing::PayPalBillingError;

/// PayPal's automatic-payments page, where a subscriber changes how they pay.
pub(crate) fn manage_url() -> Result<String, StripeOperationError> {
    let api = PayPalApiUrl::new().map_err(|_| StripeOperationError::UnexpectedStripeResponse)?;
    let web = if api.as_ref().contains(".sandbox.") {
        "https://www.sandbox.paypal.com/myaccount/autopay/"
    } else {
        "https://www.paypal.com/myaccount/autopay/"
    };
    Ok(web.to_owned())
}

/// The subscription PayPal's return URL named (`subscription_id`); without
/// one, the caller's subscriptions awaiting approval are synced.
#[derive(Debug, Default, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PayPalSyncRequest {
    /// `I-...`.
    #[serde(default)]
    pub subscription_id: Option<String>,
}

/// Whether the caller's plan is live after the sync.
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PayPalSyncResponse {
    /// The plan is granted (live, or cancelled but still within its period).
    pub active: bool,
}

fn active(decision: &Decision) -> bool {
    matches!(
        decision,
        Decision::Grant { .. } | Decision::KeepUntil { .. }
    )
}

fn paypal(ctx: &ApiContext) -> Result<&crate::api::context::PayPal, StripeOperationError> {
    ctx.paypal.as_ref().ok_or(StripeOperationError::PayPal(
        PayPalBillingError::NoSubscription,
    ))
}

/// Read the caller's subscription back from PayPal and apply it. Called by
/// the app when PayPal returns the buyer, so access does not wait on the
/// webhook; the subscription must be one created for the caller.
#[utoipa::path(
    post,
    path = "/user/paypal/sync",
    operation_id = "sync_paypal_subscription",
    request_body = PayPalSyncRequest,
    responses(
        (status = 200, body = PayPalSyncResponse),
        (status = 403, body = ErrorResponse),
        (status = 404, body = ErrorResponse),
        (status = 502, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all, err)]
pub(crate) async fn sync(
    State(ctx): State<ApiContext>,
    user: MacroAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Json(req): Json<PayPalSyncRequest>,
) -> Result<Json<PayPalSyncResponse>, StripeOperationError> {
    let billing = &paypal(&ctx)?.billing;
    let caller = &user.authorization.user.macro_user_id;
    let now = chrono::Utc::now();
    let active = match req.subscription_id.as_deref() {
        Some(id) => self::active(&billing.sync(Some(caller), id, now).await?),
        None => billing.sync_pending(caller, now).await?,
    };
    Ok(Json(PayPalSyncResponse { active }))
}

/// Cancel the caller's PayPal subscription. The plan stays until the end of
/// the period (or trial) already granted.
#[utoipa::path(
    post,
    path = "/user/paypal/cancel",
    operation_id = "cancel_paypal_subscription",
    responses(
        (status = 200, body = PayPalSyncResponse),
        (status = 404, body = ErrorResponse),
        (status = 502, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all, err)]
pub(crate) async fn cancel(
    State(ctx): State<ApiContext>,
    user: MacroAuthorizationExtractor<AuthorizationService, UserOrInternal>,
) -> Result<Json<PayPalSyncResponse>, StripeOperationError> {
    let decision = paypal(&ctx)?
        .billing
        .cancel(&user.authorization.user.macro_user_id, chrono::Utc::now())
        .await?;
    Ok(Json(PayPalSyncResponse {
        active: active(&decision),
    }))
}

/// Where PayPal sends the owner back after the seat-count approval.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PayPalSeatsRequest {
    /// The billing settings page.
    pub return_url: String,
}

/// The team subscription's billed seats against the team's members.
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PayPalSeatsResponse {
    /// Seats PayPal bills now.
    pub billed: u64,
    /// Seats the team has.
    pub members: u64,
    /// PayPal's page where the owner approves the new seat count; absent
    /// when nothing changes.
    pub approve_url: Option<String>,
}

/// Bill the caller's team subscription for one seat per member, as Stripe
/// does on joins and removals. PayPal asks the owner to approve the change.
#[utoipa::path(
    post,
    path = "/user/paypal/seats",
    operation_id = "sync_paypal_seats",
    request_body = PayPalSeatsRequest,
    responses(
        (status = 200, body = PayPalSeatsResponse),
        (status = 400, body = ErrorResponse),
        (status = 404, body = ErrorResponse),
        (status = 502, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all)]
pub(crate) async fn seats(
    State(ctx): State<ApiContext>,
    user: MacroAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Json(req): Json<PayPalSeatsRequest>,
) -> Result<Json<PayPalSeatsResponse>, axum::response::Response> {
    use axum::response::IntoResponse;

    // PayPal sends the owner here after approving: only our own app.
    if !allowed_return_url(&req.return_url) {
        return Err((
            axum::http::StatusCode::BAD_REQUEST,
            Json(ErrorResponse {
                message: "return_url is not this app".into(),
            }),
        )
            .into_response());
    }
    let seats = paypal(&ctx)
        .map_err(IntoResponse::into_response)?
        .billing
        .sync_seats(
            &user.authorization.user.macro_user_id,
            &req.return_url,
            &req.return_url,
            chrono::Utc::now(),
        )
        .await
        .map_err(|error| StripeOperationError::from(error).into_response())?;
    Ok(Json(PayPalSeatsResponse {
        billed: seats.billed,
        members: seats.members,
        approve_url: seats.approve_url,
    }))
}

/// Whether `url` is one of this app's own pages (the same allowlist as
/// sign-in's return URLs).
pub(crate) fn allowed_return_url(url: &str) -> bool {
    url::Url::parse(url).is_ok_and(|url| crate::api::login::sso::is_allowed_original_url(&url))
}

/// Whether a request to the `/team` router deleted the caller's team.
pub(crate) fn deleted_a_team(method: &axum::http::Method, path: &str, ok: bool) -> bool {
    ok && method == axum::http::Method::DELETE && matches!(path, "" | "/")
}

/// After a team is deleted, cancel its PayPal subscription at once rather
/// than at the next sweep, so the owner is not charged for seats that no
/// longer exist. The sweep still retries if PayPal is down now.
pub(crate) async fn end_deleted_team_subscription(
    State(ctx): State<ApiContext>,
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    use axum::extract::FromRequestParts;

    let method = request.method().clone();
    let path = request.uri().path().to_owned();
    let (mut parts, body) = request.into_parts();
    // The deleting owner's team subscriptions, read before the delete; the
    // teams router does its own authorization either way.
    let team_subscriptions = match (&ctx.paypal, deleted_a_team(&method, &path, true)) {
        (Some(paypal), true) => {
            match MacroAuthorizationExtractor::<AuthorizationService, UserOrInternal>::from_request_parts(
                &mut parts, &ctx,
            )
            .await
            {
                Ok(user) => paypal
                    .billing
                    .team_subscriptions(&user.authorization.user.macro_user_id)
                    .await
                    .unwrap_or_default(),
                Err(_) => Vec::new(),
            }
        }
        _ => Vec::new(),
    };
    let response = next
        .run(axum::extract::Request::from_parts(parts, body))
        .await;
    if deleted_a_team(&method, &path, response.status().is_success())
        && !team_subscriptions.is_empty()
        && let Some(paypal) = &ctx.paypal
    {
        // In the background: the owner's response never waits on PayPal,
        // and the cancel still runs if they go away. Only the subscriptions
        // of the team just deleted; the sweep retries what fails.
        let billing = paypal.billing.clone();
        tokio::spawn(async move {
            billing.end_team_subscriptions(team_subscriptions).await;
        });
    }
    response
}

#[cfg(test)]
mod team_deletion_test {
    use axum::http::Method;

    use super::deleted_a_team;

    #[test]
    fn only_a_successful_team_delete_ends_its_subscription() {
        assert!(deleted_a_team(&Method::DELETE, "/", true));
        assert!(deleted_a_team(&Method::DELETE, "", true));
        assert!(!deleted_a_team(&Method::DELETE, "/", false));
        assert!(!deleted_a_team(&Method::GET, "/", true));
        assert!(!deleted_a_team(&Method::DELETE, "/invite/abc", true));
    }

    /// R15: the seat approval only ever returns to this app.
    #[test]
    fn seat_approval_returns_only_to_this_app() {
        assert!(!super::allowed_return_url("https://evil.example/phish"));
        assert!(!super::allowed_return_url("not a url"));
    }
}
