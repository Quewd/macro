//! Axum router for the sections document.

use std::sync::Arc;

use axum::{
    Json, Router,
    extract::{FromRef, State},
    http::StatusCode,
    response::IntoResponse,
    routing::get,
};
use model_error_response::ErrorResponse;
use quewd_authorization::{
    QuewdAuthorizationExtractor, QuewdAuthorizationService, QuewdAuthorizationState, UserOrInternal,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::domain::{SectionsError, SectionsRepo, validate_document};

#[cfg(test)]
mod test;

/// Router state for the sections endpoints.
pub struct SectionsRouterState<R, Auth> {
    repo: Arc<R>,
    authorization_state: QuewdAuthorizationState<Auth>,
}

impl<R, Auth> Clone for SectionsRouterState<R, Auth> {
    fn clone(&self) -> Self {
        Self {
            repo: self.repo.clone(),
            authorization_state: self.authorization_state.clone(),
        }
    }
}

impl<R, Auth> SectionsRouterState<R, Auth> {
    /// Create router state from a repository and authorization state.
    pub fn new(repo: Arc<R>, authorization_state: QuewdAuthorizationState<Auth>) -> Self {
        Self {
            repo,
            authorization_state,
        }
    }
}

impl<R, Auth> FromRef<SectionsRouterState<R, Auth>> for QuewdAuthorizationState<Auth> {
    fn from_ref(state: &SectionsRouterState<R, Auth>) -> Self {
        state.authorization_state.clone()
    }
}

/// Build the sections router.
///
/// Routes:
/// - `GET /` — the caller's sections document, or none yet.
/// - `PUT /` — replace it, if it is still the version the caller read.
pub fn conversation_sections_router<R, Auth, T>(state: SectionsRouterState<R, Auth>) -> Router<T>
where
    R: SectionsRepo,
    Auth: QuewdAuthorizationService,
    T: Send + Sync + 'static,
{
    Router::new()
        .route(
            "/",
            get(get_sections_handler::<R, Auth>).put(put_sections_handler::<R, Auth>),
        )
        .with_state(state)
}

/// The caller's stored sections.
#[derive(Debug, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SectionsResponse {
    /// The document, or null when the caller has none yet.
    #[schema(value_type = Option<Object>)]
    pub document: Option<Value>,
    /// Version to send back as `baseVersion`; 0 when nothing is stored.
    pub version: i64,
}

/// Replace the caller's sections.
#[derive(Debug, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PutSectionsRequest {
    /// The whole new document.
    #[schema(value_type = Object)]
    pub document: Value,
    /// The version the caller last read; 0 when it read none.
    pub base_version: i64,
}

/// The version after a write.
#[derive(Debug, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PutSectionsResponse {
    /// The stored version.
    pub version: i64,
}

/// Get the caller's conversation sections.
#[utoipa::path(
    get,
    tag = "conversation-sections",
    operation_id = "get_conversation_sections",
    path = "/conversation-sections",
    responses(
        (status = 200, body = SectionsResponse),
        (status = 401, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(err, skip_all)]
pub async fn get_sections_handler<R, Auth>(
    State(state): State<SectionsRouterState<R, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
) -> Result<Json<SectionsResponse>, SectionsError>
where
    R: SectionsRepo,
    Auth: QuewdAuthorizationService,
{
    let stored = state
        .repo
        .get(&user.authorization.user.macro_user_id)
        .await?;
    Ok(Json(match stored {
        Some(stored) => SectionsResponse {
            document: Some(stored.document),
            version: stored.version,
        },
        None => SectionsResponse {
            document: None,
            version: 0,
        },
    }))
}

/// Replace the caller's conversation sections.
#[utoipa::path(
    put,
    tag = "conversation-sections",
    operation_id = "put_conversation_sections",
    path = "/conversation-sections",
    request_body = PutSectionsRequest,
    responses(
        (status = 200, body = PutSectionsResponse),
        (status = 400, body = ErrorResponse),
        (status = 401, body = ErrorResponse),
        (status = 409, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(err, skip_all)]
pub async fn put_sections_handler<R, Auth>(
    State(state): State<SectionsRouterState<R, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Json(request): Json<PutSectionsRequest>,
) -> Result<Json<PutSectionsResponse>, SectionsError>
where
    R: SectionsRepo,
    Auth: QuewdAuthorizationService,
{
    validate_document(&request.document)?;
    let version = state
        .repo
        .put(
            &user.authorization.user.macro_user_id,
            &request.document,
            request.base_version.max(0),
        )
        .await?;
    Ok(Json(PutSectionsResponse { version }))
}

impl IntoResponse for SectionsError {
    fn into_response(self) -> axum::response::Response {
        let status = match &self {
            SectionsError::Invalid(_) => StatusCode::BAD_REQUEST,
            SectionsError::Conflict => StatusCode::CONFLICT,
            SectionsError::Storage(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        let message = match &self {
            SectionsError::Storage(_) => {
                tracing::error!(error = ?self, "conversation sections storage error");
                "internal server error".to_string()
            }
            error => error.to_string(),
        };
        (
            status,
            Json(ErrorResponse {
                message: message.into(),
            }),
        )
            .into_response()
    }
}
