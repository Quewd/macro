//! In-app purchases made in the phone apps: what is on sale, and the app's
//! proof of a purchase (a signed App Store transaction, or a Google Play
//! purchase token). Every route answers 404 while in-app purchases are off.
//!
//! The app never says what a purchase is worth: the proof is verified with
//! Apple's certificate chain, or read back from Google, and must carry the
//! caller's own account token.

use axum::{
    Json,
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use chrono::{DateTime, Utc};
use model::response::ErrorResponse;
use quewd_authorization::{MacroAuthorizationExtractor, UserOrInternal};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::api::context::{ApiContext, AuthorizationService, StoreRuntime};
use crate::domain::store_purchases::{Decision, ProductKind, PurchaseFacts, Refusal, StoreState};
use crate::outbound::apple_store::AppleError;
use crate::outbound::google_play::GooglePlayError;
use crate::service::store_billing::{Outcome, StoreBillingError};

#[cfg(test)]
mod test;

/// Why a store route refused.
#[derive(Debug, thiserror::Error)]
pub(crate) enum StoreRouteError {
    /// In-app purchases are off, or this store is not configured.
    #[error("in-app purchases are not available")]
    Off,
    /// The proof is not a valid, trusted purchase.
    #[error("purchase proof refused")]
    BadProof,
    /// Nothing was granted: wrong account, unknown product, sandbox.
    #[error(transparent)]
    Refused(Refusal),
    /// The caller has no account to attach a purchase to.
    #[error("account not found")]
    NoAccount,
    /// The store could not be reached.
    #[error("store unavailable")]
    Upstream,
    /// Our storage failed; the app may retry.
    #[error("try again")]
    Internal,
}

impl From<StoreBillingError> for StoreRouteError {
    fn from(error: StoreBillingError) -> Self {
        match error {
            StoreBillingError::Refused(refusal) => Self::Refused(refusal),
            StoreBillingError::NoAccount => Self::NoAccount,
            StoreBillingError::Port(_) => Self::Internal,
        }
    }
}

impl From<AppleError> for StoreRouteError {
    fn from(error: AppleError) -> Self {
        match error {
            AppleError::Openssl(_) => Self::Internal,
            _ => Self::BadProof,
        }
    }
}

impl From<GooglePlayError> for StoreRouteError {
    fn from(error: GooglePlayError) -> Self {
        match error {
            GooglePlayError::Http(_) | GooglePlayError::Status(_) => Self::Upstream,
            GooglePlayError::ServiceAccount => Self::Internal,
            _ => Self::BadProof,
        }
    }
}

impl IntoResponse for StoreRouteError {
    fn into_response(self) -> Response {
        let status = match &self {
            Self::Off => StatusCode::NOT_FOUND,
            Self::BadProof => StatusCode::BAD_REQUEST,
            Self::Refused(Refusal::UnknownProduct(_)) => StatusCode::BAD_REQUEST,
            Self::Refused(Refusal::AlreadyLinked(_)) => StatusCode::CONFLICT,
            Self::Refused(Refusal::PlanRequired) => StatusCode::PAYMENT_REQUIRED,
            Self::Refused(_) => StatusCode::FORBIDDEN,
            Self::NoAccount => StatusCode::NOT_FOUND,
            Self::Upstream => StatusCode::BAD_GATEWAY,
            Self::Internal => StatusCode::SERVICE_UNAVAILABLE,
        };
        (
            status,
            Json(ErrorResponse {
                message: self.to_string().into(),
            }),
        )
            .into_response()
    }
}

pub(crate) fn runtime(ctx: &ApiContext) -> Result<&StoreRuntime, StoreRouteError> {
    ctx.store.as_ref().ok_or(StoreRouteError::Off)
}

/// What one store product gives.
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StoreProduct {
    /// The store's product id.
    pub id: String,
    /// `plan` or `credits`.
    pub kind: String,
    /// The plan's tier (`premium`, `business` or `max`) for a plan.
    pub tier: Option<String>,
    /// `month` or `year` for a plan.
    pub interval: Option<String>,
    /// Wallet cents a pack gives.
    pub credits_cents: Option<u32>,
}

/// In-app purchases for this account.
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StoreConfigResponse {
    /// Always true when the route answers; the app hides purchases on 404.
    pub enabled: bool,
    /// The id the app passes to the store as `appAccountToken` (App Store)
    /// and `obfuscatedAccountId` (Google Play): the purchase belongs to this
    /// account.
    pub account_token: String,
    /// What is on sale.
    pub products: Vec<StoreProduct>,
    /// Whether a credit pack can be bought now. Credits need a paid plan, so
    /// the app asks the person to choose a plan first when this is false,
    /// before any store sheet opens.
    pub can_buy_credits: bool,
}

fn tier_name(tier: roles_and_permissions::domain::model::ProductTier) -> &'static str {
    use roles_and_permissions::domain::model::ProductTier;
    match tier {
        ProductTier::Business => "business",
        ProductTier::Max => "max",
        _ => "premium",
    }
}

/// What is on sale and the account token to buy it with.
#[utoipa::path(
    get,
    path = "/user/store/config",
    operation_id = "get_store_config",
    responses(
        (status = 200, body = StoreConfigResponse),
        (status = 404, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all, err)]
pub(crate) async fn config(
    State(ctx): State<ApiContext>,
    user: MacroAuthorizationExtractor<AuthorizationService, UserOrInternal>,
) -> Result<Json<StoreConfigResponse>, StoreRouteError> {
    let store = runtime(&ctx)?;
    let token = store
        .billing
        .account_token(&user.authorization.user.macro_user_id)
        .await?
        .ok_or(StoreRouteError::NoAccount)?;
    let products = store
        .billing
        .products()
        .all()
        .iter()
        .map(|(id, kind)| match kind {
            ProductKind::Plan(tier) => StoreProduct {
                id: id.clone(),
                kind: "plan".into(),
                tier: Some(tier_name(*tier).into()),
                interval: store.billing.products().interval(id).map(str::to_owned),
                credits_cents: None,
            },
            ProductKind::Credits(cents) => StoreProduct {
                id: id.clone(),
                kind: "credits".into(),
                tier: None,
                interval: None,
                credits_cents: Some(*cents),
            },
        })
        .collect();
    let can_buy_credits = store
        .billing
        .can_buy_credits(&user.authorization.user.macro_user_id)
        .await?;
    Ok(Json(StoreConfigResponse {
        enabled: true,
        account_token: token.to_string(),
        products,
        can_buy_credits,
    }))
}

/// One purchase the app proves.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase", tag = "platform")]
pub enum StoreProof {
    /// An App Store transaction: StoreKit 2's signed transaction (JWS).
    #[serde(rename_all = "camelCase")]
    Apple {
        /// The signed transaction.
        signed_transaction: String,
    },
    /// A Google Play purchase.
    #[serde(rename_all = "camelCase")]
    Google {
        /// The Play product (subscription or pack) id.
        product_id: String,
        /// The purchase token.
        purchase_token: String,
    },
}

/// The app's proof of one purchase.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StoreVerifyRequest {
    /// The proof.
    #[serde(flatten)]
    pub proof: StoreProof,
}

/// What a verified purchase did.
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StoreVerifyResponse {
    /// `plan_granted`, `credits_granted`, `plan_ended`, `credits_reversed` or
    /// `unchanged` (already applied, or not yet paid).
    pub result: &'static str,
}

fn result_of(decision: &Decision) -> &'static str {
    match decision {
        Decision::Grant { .. } => "plan_granted",
        Decision::GrantCredits { .. } => "credits_granted",
        Decision::Revoke { .. } => "plan_ended",
        Decision::ReverseCredits { .. } => "credits_reversed",
        Decision::Ignore => "unchanged",
    }
}

/// Facts for one proof: verified (Apple) or read back from the store
/// (Google); never the app's own claim.
async fn facts_of(
    store: &StoreRuntime,
    proof: &StoreProof,
    now: DateTime<Utc>,
) -> Result<PurchaseFacts, StoreRouteError> {
    match proof {
        StoreProof::Apple { signed_transaction } => {
            Ok(store.apple.transaction(signed_transaction, now)?)
        }
        StoreProof::Google {
            product_id,
            purchase_token,
        } => {
            let google = store.google.as_ref().ok_or(StoreRouteError::Off)?;
            match store.billing.products().kind(product_id) {
                Some(ProductKind::Credits(_)) => {
                    Ok(google.product(product_id, purchase_token, now).await?)
                }
                // A plan, or a product we do not sell: the service refuses
                // the unknown one after the read.
                _ => Ok(google.subscription(purchase_token, now).await?),
            }
        }
    }
}

/// Google wants a purchase acknowledged (or a pack consumed) within three
/// days or it refunds it: done after the grant, and safe to repeat.
pub(crate) async fn settle_with_store(
    store: &StoreRuntime,
    proof: &StoreProof,
    facts: &PurchaseFacts,
) {
    let (
        StoreProof::Google {
            product_id,
            purchase_token,
        },
        Some(google),
    ) = (proof, &store.google)
    else {
        return;
    };
    if facts.state != StoreState::Active && facts.state != StoreState::Grace {
        return;
    }
    let settled = match store.billing.products().kind(product_id) {
        Some(ProductKind::Credits(_)) => google.consume_product(product_id, purchase_token).await,
        Some(ProductKind::Plan(_)) => {
            google
                .acknowledge_subscription(product_id, purchase_token)
                .await
        }
        None => return,
    };
    if let Err(error) = settled {
        tracing::warn!(error = ?error, "could not acknowledge a google play purchase; the app will retry");
    }
}

async fn apply_proof(
    ctx: &ApiContext,
    caller: &quewd_user_id::user_id::MacroUserIdStr<'_>,
    proof: &StoreProof,
) -> Result<&'static str, StoreRouteError> {
    let store = runtime(ctx)?;
    let now = Utc::now();
    let facts = facts_of(store, proof, now).await?;
    let outcome = store.billing.apply_for_caller(caller, &facts, now).await?;
    settle_with_store(store, proof, &facts).await;
    Ok(match outcome {
        Outcome::Applied(decision) => result_of(&decision),
        Outcome::Duplicate | Outcome::Unmatched => "unchanged",
    })
}

/// Apply a purchase just made in the app.
#[utoipa::path(
    post,
    path = "/user/store/verify",
    operation_id = "verify_store_purchase",
    request_body = StoreVerifyRequest,
    responses(
        (status = 200, body = StoreVerifyResponse),
        (status = 400, body = ErrorResponse),
        (status = 403, body = ErrorResponse),
        (status = 404, body = ErrorResponse),
        (status = 409, body = ErrorResponse),
        (status = 502, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all, err)]
pub(crate) async fn verify(
    State(ctx): State<ApiContext>,
    user: MacroAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Json(req): Json<StoreVerifyRequest>,
) -> Result<Json<StoreVerifyResponse>, StoreRouteError> {
    let caller = &user.authorization.user.macro_user_id;
    let result = apply_proof(&ctx, caller, &req.proof).await?;
    Ok(Json(StoreVerifyResponse { result }))
}

/// The purchases the store lists for this device's store account.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StoreRestoreRequest {
    /// Each purchase the store gave back.
    pub purchases: Vec<StoreProof>,
}

/// How many restored purchases changed something.
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StoreRestoreResponse {
    /// Purchases that granted or ended something.
    pub applied: u32,
    /// Purchases that belong to another account or were refused.
    pub refused: u32,
}

/// The most purchases one restore takes.
const MAX_RESTORE: usize = 50;

/// Restore purchases: apply what the store lists. A purchase of another
/// account is refused, never moved.
#[utoipa::path(
    post,
    path = "/user/store/restore",
    operation_id = "restore_store_purchases",
    request_body = StoreRestoreRequest,
    responses(
        (status = 200, body = StoreRestoreResponse),
        (status = 400, body = ErrorResponse),
        (status = 404, body = ErrorResponse),
        (status = 502, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all, fields(count = req.purchases.len()), err)]
pub(crate) async fn restore(
    State(ctx): State<ApiContext>,
    user: MacroAuthorizationExtractor<AuthorizationService, UserOrInternal>,
    Json(req): Json<StoreRestoreRequest>,
) -> Result<Json<StoreRestoreResponse>, StoreRouteError> {
    runtime(&ctx)?;
    if req.purchases.len() > MAX_RESTORE {
        return Err(StoreRouteError::BadProof);
    }
    let caller = &user.authorization.user.macro_user_id;
    let mut response = StoreRestoreResponse {
        applied: 0,
        refused: 0,
    };
    for proof in &req.purchases {
        match apply_proof(&ctx, caller, proof).await {
            Ok("unchanged") => {}
            Ok(_) => response.applied += 1,
            Err(StoreRouteError::Refused(_) | StoreRouteError::BadProof) => response.refused += 1,
            Err(error) => return Err(error),
        }
    }
    Ok(Json(response))
}
