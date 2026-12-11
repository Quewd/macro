//! Axum router for the staff admin endpoints.
//!
//! Nested under `/admin` by the authentication service. Every route requires
//! a person signed in with a session (never an API key, SDK/MCP token, agent
//! run, manager credential or internal service) who holds the
//! `write:admin_panel` permission:
//! - `GET /users?q=&limit=` — people, newest first
//! - `GET /ai-usage?days=&limit=` — AI usage and cost per person
//! - `GET /paypal-subscriptions?limit=` — PayPal subscriptions, newest first

#[cfg(test)]
mod test;

use std::sync::Arc;

use axum::{
    Json, Router,
    extract::{FromRef, Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::get,
};
use model_error_response::ErrorResponse;
use quewd_authorization::{
    CredentialOrigin, MacroAuthorizationExtractor, MacroAuthorizationService, MacroAuthorizationState,
    UserOnly,
};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::domain::{
    models::{AdminPaypalSubscription, AdminUser, AiUsageSummary, StaffAdminError},
    ports::StaffAdminService,
};

impl IntoResponse for StaffAdminError {
    fn into_response(self) -> axum::response::Response {
        let status_code = match &self {
            StaffAdminError::Forbidden => StatusCode::FORBIDDEN,
            StaffAdminError::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        if status_code.is_server_error() {
            tracing::error!(error = ?self, "internal server error");
        }
        (
            status_code,
            Json(ErrorResponse {
                message: self.to_string().into(),
            }),
        )
            .into_response()
    }
}

/// Router state containing the staff admin service.
pub struct StaffAdminRouterState<T, Auth> {
    /// The staff admin service implementation.
    pub service: Arc<T>,
    /// State for request authorization.
    pub authorization_state: MacroAuthorizationState<Auth>,
}

impl<T, Auth> Clone for StaffAdminRouterState<T, Auth> {
    fn clone(&self) -> Self {
        Self {
            service: self.service.clone(),
            authorization_state: self.authorization_state.clone(),
        }
    }
}

impl<T, Auth> FromRef<StaffAdminRouterState<T, Auth>> for MacroAuthorizationState<Auth> {
    fn from_ref(state: &StaffAdminRouterState<T, Auth>) -> Self {
        state.authorization_state.clone()
    }
}

/// Query for the users list.
#[derive(Debug, Deserialize, IntoParams)]
pub struct UsersQuery {
    /// Part of an email or name.
    pub q: Option<String>,
    /// Most rows (1-200, default 50).
    pub limit: Option<u32>,
}

/// Query for the AI usage summary.
#[derive(Debug, Deserialize, IntoParams)]
pub struct AiUsageQuery {
    /// Window in days (1-365, default 30).
    pub days: Option<u32>,
    /// Most rows (1-200, default 50).
    pub limit: Option<u32>,
}

/// Query for the PayPal subscriptions list.
#[derive(Debug, Deserialize, IntoParams)]
pub struct LimitQuery {
    /// Most rows (1-200, default 50).
    pub limit: Option<u32>,
}

/// People.
#[derive(Debug, Serialize, ToSchema)]
pub struct AdminUsers {
    /// The people on this page.
    pub users: Vec<AdminUser>,
    /// People matching the search across every page.
    pub total: i64,
}

/// AI usage per person.
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AdminAiUsage {
    /// Window in days the totals cover.
    pub days: u32,
    /// The costliest people, one row each, up to the limit.
    pub usage: Vec<AiUsageSummary>,
    /// People with any usage in the window.
    pub people: i64,
    /// Cost of every priced completion in the window, in US dollars.
    pub cost_usd: f64,
    /// Completions in the window with no recorded price, left out of the cost.
    pub unpriced: i64,
}

/// PayPal subscriptions.
#[derive(Debug, Serialize, ToSchema)]
pub struct AdminPaypalSubscriptions {
    /// The subscriptions on this page.
    pub subscriptions: Vec<AdminPaypalSubscription>,
    /// Subscriptions across every page.
    pub total: i64,
}

type Auth<A> = MacroAuthorizationExtractor<A, UserOnly>;

/// The signed-in person behind a request. Admin data is for staff at a
/// screen, so only a session credential counts; delegated credentials acting
/// for a staff account are refused.
fn session_caller<A: MacroAuthorizationService>(
    authorization: &Auth<A>,
) -> Result<&str, StaffAdminError> {
    let user = &authorization.authorization;
    match user.origin {
        CredentialOrigin::Session if user.agent_id.is_none() && user.routine_id.is_none() => {
            Ok(user.macro_user_id.as_ref())
        }
        _ => Err(StaffAdminError::Forbidden),
    }
}

/// People with roles, team, quota and last sign-in. Admin only.
#[utoipa::path(
    tag = "staff_admin",
    get,
    path = "/admin/users",
    operation_id = "admin_list_users",
    params(UsersQuery),
    responses(
        (status = 200, body = AdminUsers),
        (status = 401, body = ErrorResponse),
        (status = 403, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all, err)]
pub async fn list_users<T: StaffAdminService, A: MacroAuthorizationService>(
    State(state): State<StaffAdminRouterState<T, A>>,
    authorization: Auth<A>,
    Query(query): Query<UsersQuery>,
) -> Result<Json<AdminUsers>, StaffAdminError> {
    let caller = session_caller(&authorization)?;
    let page = state
        .service
        .list_users(caller, query.q.as_deref(), query.limit)
        .await?;
    Ok(Json(AdminUsers {
        users: page.items,
        total: page.total,
    }))
}

/// AI usage and cost per person. Admin only.
#[utoipa::path(
    tag = "staff_admin",
    get,
    path = "/admin/ai-usage",
    operation_id = "admin_ai_usage",
    params(AiUsageQuery),
    responses(
        (status = 200, body = AdminAiUsage),
        (status = 401, body = ErrorResponse),
        (status = 403, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all, err)]
pub async fn ai_usage<T: StaffAdminService, A: MacroAuthorizationService>(
    State(state): State<StaffAdminRouterState<T, A>>,
    authorization: Auth<A>,
    Query(query): Query<AiUsageQuery>,
) -> Result<Json<AdminAiUsage>, StaffAdminError> {
    let caller = session_caller(&authorization)?;
    let report = state
        .service
        .ai_usage(caller, query.days, query.limit)
        .await?;
    Ok(Json(AdminAiUsage {
        days: crate::domain::models::clamp_days(query.days),
        usage: report.usage,
        people: report.people,
        cost_usd: report.cost_usd,
        unpriced: report.unpriced,
    }))
}

/// PayPal subscriptions. Admin only.
#[utoipa::path(
    tag = "staff_admin",
    get,
    path = "/admin/paypal-subscriptions",
    operation_id = "admin_paypal_subscriptions",
    params(LimitQuery),
    responses(
        (status = 200, body = AdminPaypalSubscriptions),
        (status = 401, body = ErrorResponse),
        (status = 403, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all, err)]
pub async fn paypal_subscriptions<T: StaffAdminService, A: MacroAuthorizationService>(
    State(state): State<StaffAdminRouterState<T, A>>,
    authorization: Auth<A>,
    Query(query): Query<LimitQuery>,
) -> Result<Json<AdminPaypalSubscriptions>, StaffAdminError> {
    let caller = session_caller(&authorization)?;
    let page = state
        .service
        .paypal_subscriptions(caller, query.limit)
        .await?;
    Ok(Json(AdminPaypalSubscriptions {
        subscriptions: page.items,
        total: page.total,
    }))
}

/// Build the staff admin router.
pub fn staff_admin_router<T, A, S>(state: StaffAdminRouterState<T, A>) -> Router<S>
where
    T: StaffAdminService,
    A: MacroAuthorizationService,
    S: Send + Sync + 'static,
{
    Router::new()
        .route("/users", get(list_users::<T, A>))
        .route("/ai-usage", get(ai_usage::<T, A>))
        .route("/paypal-subscriptions", get(paypal_subscriptions::<T, A>))
        .with_state(state)
}
