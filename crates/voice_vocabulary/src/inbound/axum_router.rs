//! Axum router for the voice vocabulary endpoints.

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
    models::{MAX_DICTIONARY_BYTES, MAX_SNIPPETS_BYTES, VoiceVocabulary, VoiceVocabularyError},
    ports::VoiceVocabularyService,
};

/// Room for both texts in JSON escaping, and no more.
const BODY_LIMIT_BYTES: usize = 2 * (MAX_DICTIONARY_BYTES + MAX_SNIPPETS_BYTES);

/// Router state for the voice vocabulary endpoints.
pub struct VoiceVocabularyRouterState<S, Auth> {
    service: Arc<S>,
    authorization_state: QuewdAuthorizationState<Auth>,
}

impl<S, Auth> Clone for VoiceVocabularyRouterState<S, Auth> {
    fn clone(&self) -> Self {
        Self {
            service: self.service.clone(),
            authorization_state: self.authorization_state.clone(),
        }
    }
}

impl<S: VoiceVocabularyService, Auth> VoiceVocabularyRouterState<S, Auth> {
    /// Create router state from a shared service and authorization state.
    pub fn new(service: Arc<S>, authorization_state: QuewdAuthorizationState<Auth>) -> Self {
        Self {
            service,
            authorization_state,
        }
    }
}

impl<S, Auth> FromRef<VoiceVocabularyRouterState<S, Auth>> for QuewdAuthorizationState<Auth> {
    fn from_ref(state: &VoiceVocabularyRouterState<S, Auth>) -> Self {
        state.authorization_state.clone()
    }
}

/// Build the voice vocabulary router.
///
/// Routes:
/// - `GET /voice-vocabulary` — the caller's dictionary and snippets.
/// - `PUT /voice-vocabulary` — replace them.
pub fn voice_vocabulary_router<S, Auth, T>(
    state: VoiceVocabularyRouterState<S, Auth>,
) -> Router<T>
where
    S: VoiceVocabularyService,
    Auth: QuewdAuthorizationService,
    T: Send + Sync + 'static,
{
    Router::new()
        .route(
            "/voice-vocabulary",
            get(get_voice_vocabulary_handler::<S, Auth>)
                .put(put_voice_vocabulary_handler::<S, Auth>),
        )
        .layer(DefaultBodyLimit::max(BODY_LIMIT_BYTES))
        .with_state(state)
}

/// Get the caller's dictation dictionary and snippets.
#[utoipa::path(
    get,
    tag = "user",
    operation_id = "get_voice_vocabulary",
    path = "/user/voice-vocabulary",
    responses(
        (status = 200, body = VoiceVocabulary),
        (status = 401, body = ErrorResponse),
        (status = 404, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(err, skip_all)]
pub async fn get_voice_vocabulary_handler<S, Auth>(
    State(state): State<VoiceVocabularyRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
) -> Result<Json<VoiceVocabulary>, VoiceVocabularyError>
where
    S: VoiceVocabularyService,
    Auth: QuewdAuthorizationService,
{
    let vocabulary = state
        .service
        .get(&user.authorization.user.macro_user_id)
        .await?;
    Ok(Json(vocabulary))
}

/// Replace the caller's dictation dictionary and snippets.
#[utoipa::path(
    put,
    tag = "user",
    operation_id = "put_voice_vocabulary",
    path = "/user/voice-vocabulary",
    request_body = VoiceVocabulary,
    responses(
        (status = 204, description = "Vocabulary saved"),
        (status = 400, body = ErrorResponse),
        (status = 401, body = ErrorResponse),
        (status = 404, body = ErrorResponse),
        (status = 413, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(err, skip_all)]
pub async fn put_voice_vocabulary_handler<S, Auth>(
    State(state): State<VoiceVocabularyRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Json(body): Json<VoiceVocabulary>,
) -> Result<StatusCode, VoiceVocabularyError>
where
    S: VoiceVocabularyService,
    Auth: QuewdAuthorizationService,
{
    state
        .service
        .set(&user.authorization.user.macro_user_id, body)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

impl IntoResponse for VoiceVocabularyError {
    fn into_response(self) -> axum::response::Response {
        let (status_code, message) = match &self {
            VoiceVocabularyError::UserNotFound => (StatusCode::NOT_FOUND, self.to_string()),
            VoiceVocabularyError::TooLong => (StatusCode::PAYLOAD_TOO_LARGE, self.to_string()),
            VoiceVocabularyError::Internal(_) => {
                tracing::error!(error=?self, "voice vocabulary internal server error");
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
