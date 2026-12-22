//! Marketplace orders: checkout through PayPal Orders, the return from
//! PayPal, and the order's list, page and steps for buyer and seller.

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use model::response::ErrorResponse;
use quewd_authorization::{QuewdAuthorizationExtractor, UserOrInternal};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::api::context::{ApiContext, AuthorizationService, MarketplaceOrdersType};
use crate::domain::marketplace_orders::{Action, OrderStatus, StepRefused};
use crate::service::marketplace_orders::{
    CheckoutRequest, CheckoutStarted, DeliveryFile, OrderDetail, OrderError, OrderView, Quote,
};

#[cfg(test)]
mod test;

/// The web app's public origins PayPal may send a buyer back to.
const WEB_HOSTS: [&str; 4] = [
    "quewd.com",
    "www.quewd.com",
    "app.quewd.com",
    "v2.quewd.com",
];

/// The origin of `url` when it is one of this app's web pages PayPal can
/// return a browser to: https on the app's public hosts, and on a local
/// stack also its own frontend origin and localhost. Nothing else (not the
/// desktop app's schemes, not the hosts sign-in keeps for older builds).
pub(crate) fn web_origin(url: &str) -> Option<String> {
    let local = match quewd_env::Environment::new_or_prod() {
        quewd_env::Environment::Local => Some(crate::api::utils::default_redirect_url()),
        _ => None,
    };
    web_origin_in(url, local.as_ref())
}

/// [`web_origin`] with the local frontend origin (`None` off a local stack).
fn web_origin_in(url: &str, local: Option<&url::Url>) -> Option<String> {
    let parsed = url::Url::parse(url).ok()?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return None;
    }
    let host = parsed.host_str()?;
    let web = match parsed.scheme() {
        "https" => WEB_HOSTS.contains(&host),
        _ => false,
    } || local.is_some_and(|local| {
        local.origin() == parsed.origin()
            || (matches!(parsed.scheme(), "http" | "https") && host == "localhost")
    });
    web.then(|| parsed.origin().ascii_serialization())
}

impl IntoResponse for OrderError {
    fn into_response(self) -> Response {
        let status = match &self {
            OrderError::NotFound => StatusCode::NOT_FOUND,
            OrderError::Invalid(_) => StatusCode::BAD_REQUEST,
            OrderError::Refused(StepRefused::WrongParty) => StatusCode::FORBIDDEN,
            OrderError::Refused(_) | OrderError::Conflict => StatusCode::CONFLICT,
            OrderError::InvalidSignature => StatusCode::BAD_REQUEST,
            OrderError::Upstream(_) => StatusCode::BAD_GATEWAY,
            OrderError::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        if status.is_server_error() {
            tracing::error!(error = ?self, "marketplace order request failed");
        }
        (
            status,
            Json(ErrorResponse {
                message: self.to_string().into(),
            }),
        )
            .into_response()
    }
}

fn orders(ctx: &ApiContext) -> Result<&MarketplaceOrdersType, OrderError> {
    ctx.paypal
        .as_ref()
        .map(|paypal| paypal.orders.as_ref())
        .ok_or(OrderError::NotFound)
}

/// A checkout request with the page PayPal returns the buyer to.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckoutBody {
    /// What to buy.
    #[serde(flatten)]
    pub request: CheckoutRequest,
    /// Any page of this web app; PayPal returns to its origin.
    pub return_url: String,
}

/// Start a checkout: the server prices the package and creates the PayPal
/// order; the app sends the buyer to `approveUrl`.
#[tracing::instrument(skip_all)]
pub(crate) async fn checkout(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Json(body): Json<CheckoutBody>,
) -> Result<Json<CheckoutStarted>, OrderError> {
    let origin =
        web_origin(&body.return_url).ok_or(OrderError::Invalid("returnUrl is not this app"))?;
    let started = orders(&ctx)?
        .checkout(
            user.authorization.user.macro_user_id.as_ref(),
            &body.request,
            &origin,
            chrono::Utc::now(),
        )
        .await?;
    Ok(Json(started))
}

/// What a package costs, priced by the server (the checkout page shows this,
/// never a price of its own).
#[tracing::instrument(skip_all)]
pub(crate) async fn quote(
    State(ctx): State<ApiContext>,
    _user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    axum::extract::Query(request): axum::extract::Query<CheckoutRequest>,
) -> Result<Json<Quote>, OrderError> {
    Ok(Json(orders(&ctx)?.quote(&request).await?))
}

/// The caller's orders as buyer and seller.
#[derive(Debug, Serialize)]
pub struct OrderList {
    /// Newest first.
    pub orders: Vec<OrderView>,
}

/// List the caller's orders.
#[tracing::instrument(skip_all)]
pub(crate) async fn list(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
) -> Result<Json<OrderList>, OrderError> {
    let orders = orders(&ctx)?
        .list(user.authorization.user.macro_user_id.as_ref())
        .await?;
    Ok(Json(OrderList { orders }))
}

/// One order with its thread.
#[tracing::instrument(skip_all)]
pub(crate) async fn get(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
) -> Result<Json<OrderDetail>, OrderError> {
    Ok(Json(
        orders(&ctx)?
            .get(user.authorization.user.macro_user_id.as_ref(), id)
            .await?,
    ))
}

/// The order's status after settling with PayPal.
#[derive(Debug, Serialize)]
pub struct PayResponse {
    /// Where the order is now.
    pub status: OrderStatus,
}

/// The buyer is back from PayPal: capture now rather than wait for the webhook.
#[tracing::instrument(skip_all)]
pub(crate) async fn pay(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
) -> Result<Json<PayResponse>, OrderError> {
    let status = orders(&ctx)?
        .returned(
            user.authorization.user.macro_user_id.as_ref(),
            id,
            chrono::Utc::now(),
        )
        .await?;
    Ok(Json(PayResponse { status }))
}

/// PayPal's page for finishing an unpaid order.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResumeResponse {
    /// PayPal's approval page.
    pub approve_url: String,
}

/// The buyer finishes paying an unpaid order at PayPal.
#[tracing::instrument(skip_all)]
pub(crate) async fn resume(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
) -> Result<Json<ResumeResponse>, OrderError> {
    let approve_url = orders(&ctx)?
        .resume(
            user.authorization.user.macro_user_id.as_ref(),
            id,
            chrono::Utc::now(),
        )
        .await?;
    Ok(Json(ResumeResponse { approve_url }))
}

/// A message or note.
#[derive(Debug, Deserialize)]
pub struct TextBody {
    /// Its text.
    #[serde(default)]
    pub body: String,
}

/// Write in the order's thread.
#[tracing::instrument(skip_all)]
pub(crate) async fn message(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
    Json(body): Json<TextBody>,
) -> Result<Json<OrderDetail>, OrderError> {
    Ok(Json(
        orders(&ctx)?
            .message(
                user.authorization.user.macro_user_id.as_ref(),
                id,
                &body.body,
                chrono::Utc::now(),
            )
            .await?,
    ))
}

/// A delivery: a note and V2 documents.
#[derive(Debug, Deserialize)]
pub struct DeliverBody {
    /// The seller's note.
    #[serde(default)]
    pub message: String,
    /// Files.
    #[serde(default)]
    pub files: Vec<DeliveryFile>,
}

/// The seller delivers.
#[tracing::instrument(skip_all)]
pub(crate) async fn deliver(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
    Json(body): Json<DeliverBody>,
) -> Result<Json<OrderDetail>, OrderError> {
    Ok(Json(
        orders(&ctx)?
            .deliver(
                user.authorization.user.macro_user_id.as_ref(),
                id,
                &body.message,
                body.files,
                chrono::Utc::now(),
            )
            .await?,
    ))
}

/// The buyer asks for a revision.
#[tracing::instrument(skip_all)]
pub(crate) async fn revision(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
    Json(body): Json<TextBody>,
) -> Result<Json<OrderDetail>, OrderError> {
    Ok(Json(
        orders(&ctx)?
            .request_revision(
                user.authorization.user.macro_user_id.as_ref(),
                id,
                &body.body,
                chrono::Utc::now(),
            )
            .await?,
    ))
}

/// The buyer accepts the delivery.
#[tracing::instrument(skip_all)]
pub(crate) async fn accept(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
) -> Result<Json<OrderDetail>, OrderError> {
    Ok(Json(
        orders(&ctx)?
            .close(
                user.authorization.user.macro_user_id.as_ref(),
                id,
                Action::Accept,
                chrono::Utc::now(),
            )
            .await?,
    ))
}

/// The buyer cancels an unpaid order.
#[tracing::instrument(skip_all)]
pub(crate) async fn cancel(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
) -> Result<Json<OrderDetail>, OrderError> {
    Ok(Json(
        orders(&ctx)?
            .close(
                user.authorization.user.macro_user_id.as_ref(),
                id,
                Action::Cancel,
                chrono::Utc::now(),
            )
            .await?,
    ))
}

/// The buyer sends the requirements of a paid order; the clock starts.
#[tracing::instrument(skip_all)]
pub(crate) async fn requirements(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
    Json(body): Json<TextBody>,
) -> Result<Json<OrderDetail>, OrderError> {
    Ok(Json(
        orders(&ctx)?
            .submit_requirements(
                user.authorization.user.macro_user_id.as_ref(),
                id,
                &body.body,
                chrono::Utc::now(),
            )
            .await?,
    ))
}

/// The seller reminds the buyer to send the requirements (once per order).
#[tracing::instrument(skip_all)]
pub(crate) async fn remind(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
) -> Result<Json<OrderDetail>, OrderError> {
    Ok(Json(
        orders(&ctx)?
            .remind_requirements(
                ctx.order_notifier.as_ref(),
                user.authorization.user.macro_user_id.as_ref(),
                id,
                chrono::Utc::now(),
            )
            .await?,
    ))
}

/// The seller starts without the requirements ("Skip brief").
#[tracing::instrument(skip_all)]
pub(crate) async fn skip_requirements(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
) -> Result<Json<OrderDetail>, OrderError> {
    Ok(Json(
        orders(&ctx)?
            .skip_requirements(
                user.authorization.user.macro_user_id.as_ref(),
                id,
                chrono::Utc::now(),
            )
            .await?,
    ))
}

/// The seller's request for a later delivery date.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionBody {
    /// The date asked for.
    pub due_at: chrono::DateTime<chrono::Utc>,
    /// Why (up to 300 characters).
    #[serde(default)]
    pub reason: String,
}

/// The seller asks the buyer for more time.
#[tracing::instrument(skip_all)]
pub(crate) async fn request_extension(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
    Json(body): Json<ExtensionBody>,
) -> Result<Json<OrderDetail>, OrderError> {
    Ok(Json(
        orders(&ctx)?
            .request_extension(
                ctx.order_notifier.as_ref(),
                user.authorization.user.macro_user_id.as_ref(),
                id,
                body.due_at,
                &body.reason,
                chrono::Utc::now(),
            )
            .await?,
    ))
}

/// The buyer accepts the seller's request for more time.
#[tracing::instrument(skip_all)]
pub(crate) async fn accept_extension(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
) -> Result<Json<OrderDetail>, OrderError> {
    decide_extension(ctx, user, id, true).await
}

/// The buyer declines the seller's request for more time.
#[tracing::instrument(skip_all)]
pub(crate) async fn decline_extension(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
) -> Result<Json<OrderDetail>, OrderError> {
    decide_extension(ctx, user, id, false).await
}

async fn decide_extension(
    ctx: ApiContext,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    id: Uuid,
    accept: bool,
) -> Result<Json<OrderDetail>, OrderError> {
    Ok(Json(
        orders(&ctx)?
            .decide_extension(
                ctx.order_notifier.as_ref(),
                user.authorization.user.macro_user_id.as_ref(),
                id,
                accept,
                chrono::Utc::now(),
            )
            .await?,
    ))
}

/// The seller's task to put an order on.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskBody {
    /// The task's document id.
    pub task_id: String,
}

/// The seller puts the order on one of their tasks.
#[tracing::instrument(skip_all)]
pub(crate) async fn task(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Path(id): Path<Uuid>,
    Json(body): Json<TaskBody>,
) -> Result<Json<OrderDetail>, OrderError> {
    Ok(Json(
        orders(&ctx)?
            .link_task(
                user.authorization.user.macro_user_id.as_ref(),
                id,
                &body.task_id,
            )
            .await?,
    ))
}
