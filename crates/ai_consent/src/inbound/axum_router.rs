//! Axum router for the AI consent endpoints.

use std::sync::Arc;

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, FromRef, State},
    http::StatusCode,
    response::IntoResponse,
    routing::get,
};
use model_error_response::ErrorResponse;
use quewd_authorization::{
    QuewdAuthorizationExtractor, QuewdAuthorizationService, QuewdAuthorizationState, UserOrInternal,
};

use crate::domain::{
    models::{AiConsent, AiConsentAgreement, AiConsentError},
    ports::AiConsentService,
};

/// The body is one small number.
const BODY_LIMIT_BYTES: usize = 1024;

/// Router state for the AI consent endpoints.
pub struct AiConsentRouterState<S, Auth> {
    service: Arc<S>,
    authorization_state: QuewdAuthorizationState<Auth>,
}

impl<S, Auth> Clone for AiConsentRouterState<S, Auth> {
    fn clone(&self) -> Self {
        Self {
            service: self.service.clone(),
            authorization_state: self.authorization_state.clone(),
        }
    }
}

impl<S: AiConsentService, Auth> AiConsentRouterState<S, Auth> {
    /// Create router state from a shared service and authorization state.
    pub fn new(service: Arc<S>, authorization_state: QuewdAuthorizationState<Auth>) -> Self {
        Self {
            service,
            authorization_state,
        }
    }
}

impl<S, Auth> FromRef<AiConsentRouterState<S, Auth>> for QuewdAuthorizationState<Auth> {
    fn from_ref(state: &AiConsentRouterState<S, Auth>) -> Self {
        state.authorization_state.clone()
    }
}

/// Build the AI consent router.
///
/// Routes:
/// - `GET /ai-consent` — whether the caller agreed, to which notice version, and when.
/// - `PUT /ai-consent` — record that the caller agreed to a notice version.
pub fn ai_consent_router<S, Auth, T>(state: AiConsentRouterState<S, Auth>) -> Router<T>
where
    S: AiConsentService,
    Auth: QuewdAuthorizationService,
    T: Send + Sync + 'static,
{
    Router::new()
        .route(
            "/ai-consent",
            get(get_ai_consent_handler::<S, Auth>).put(put_ai_consent_handler::<S, Auth>),
        )
        .layer(DefaultBodyLimit::max(BODY_LIMIT_BYTES))
        .with_state(state)
}

/// Whether the caller agreed to share what they submit with AI providers.
#[utoipa::path(
    get,
    tag = "user",
    operation_id = "get_ai_consent",
    path = "/user/ai-consent",
    responses(
        (status = 200, body = AiConsent),
        (status = 401, body = ErrorResponse),
        (status = 404, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(err, skip_all)]
pub async fn get_ai_consent_handler<S, Auth>(
    State(state): State<AiConsentRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
) -> Result<Json<AiConsent>, AiConsentError>
where
    S: AiConsentService,
    Auth: QuewdAuthorizationService,
{
    let consent = state
        .service
        .get(&user.authorization.user.macro_user_id)
        .await?;
    Ok(Json(consent))
}

/// Record that the caller agreed to the AI providers notice of a version.
#[utoipa::path(
    put,
    tag = "user",
    operation_id = "put_ai_consent",
    path = "/user/ai-consent",
    request_body = AiConsentAgreement,
    responses(
        (status = 200, body = AiConsent),
        (status = 400, body = ErrorResponse),
        (status = 401, body = ErrorResponse),
        (status = 404, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(err, skip_all)]
pub async fn put_ai_consent_handler<S, Auth>(
    State(state): State<AiConsentRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Json(body): Json<AiConsentAgreement>,
) -> Result<Json<AiConsent>, AiConsentError>
where
    S: AiConsentService,
    Auth: QuewdAuthorizationService,
{
    let consent = state
        .service
        .agree(&user.authorization.user.macro_user_id, body.version)
        .await?;
    Ok(Json(consent))
}

impl IntoResponse for AiConsentError {
    fn into_response(self) -> axum::response::Response {
        let (status_code, message) = match &self {
            AiConsentError::UserNotFound => (StatusCode::NOT_FOUND, self.to_string()),
            AiConsentError::InvalidVersion => (StatusCode::BAD_REQUEST, self.to_string()),
            AiConsentError::Internal(_) => {
                tracing::error!(error=?self, "AI consent internal server error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "internal server error".to_string(),
                )
            }
        };
        (
            status_code,
            Json(ErrorResponse {
                message: message.into(),
            }),
        )
            .into_response()
    }
}
