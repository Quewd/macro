//! HTTP routes of the mirrored session list.

use std::sync::Arc;

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, FromRef, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
};
use quewd_authorization::{
    QuewdAuthorizationExtractor, QuewdAuthorizationService, QuewdAuthorizationState, UserOnly,
};
use serde::{Deserialize, Serialize};

use crate::domain::models::{ComputerName, ComputerSession, MirrorError, MirroredSession};
use crate::domain::ports::SessionMirror;

/// Largest list body accepted (about 5000 sessions).
const MAX_BODY_BYTES: usize = 8 * 1024 * 1024;

/// Router state: the service and user authentication.
pub struct MirrorRouterState<S, A> {
    service: Arc<S>,
    authorization: QuewdAuthorizationState<A>,
}

impl<S, A> MirrorRouterState<S, A> {
    /// Compose the service and user authentication.
    pub fn new(service: Arc<S>, authorization: QuewdAuthorizationState<A>) -> Self {
        Self {
            service,
            authorization,
        }
    }
}

impl<S, A> Clone for MirrorRouterState<S, A> {
    fn clone(&self) -> Self {
        Self {
            service: self.service.clone(),
            authorization: self.authorization.clone(),
        }
    }
}

impl<S, A> FromRef<MirrorRouterState<S, A>> for QuewdAuthorizationState<A> {
    fn from_ref(state: &MirrorRouterState<S, A>) -> Self {
        state.authorization.clone()
    }
}

/// `GET /terminal-sessions` lists the caller's sessions on every computer;
/// `PUT /terminal-sessions` replaces one computer's list. Only people may
/// call it, and only about themselves.
pub fn terminal_session_mirror_router<S: SessionMirror, A: QuewdAuthorizationService>(
    state: MirrorRouterState<S, A>,
) -> Router {
    Router::new()
        .route(
            "/terminal-sessions",
            get(list_terminal_sessions::<S, A>).put(replace_terminal_sessions::<S, A>),
        )
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .with_state(state)
}

/// One computer's whole list.
#[derive(Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceTerminalSessionsRequest {
    /// The computer the list is from.
    pub computer: ComputerName,
    /// Every session on it.
    pub sessions: Vec<MirroredSession>,
}

/// The caller's sessions on every computer.
#[derive(Serialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TerminalSessionsResponse {
    /// Most recent first.
    pub sessions: Vec<ComputerSession>,
}

fn failure(error: MirrorError) -> Response {
    match error {
        MirrorError::TooMany => (StatusCode::PAYLOAD_TOO_LARGE, "too many sessions").into_response(),
        MirrorError::TooManyComputers => (StatusCode::CONFLICT, "too many computers").into_response(),
        MirrorError::Internal(_) => {
            // The report can name the account (an email), so only its kind is logged.
            tracing::error!(error_kind = "terminal_session_mirror_storage", "terminal session mirror failed");
            StatusCode::SERVICE_UNAVAILABLE.into_response()
        }
    }
}

/// List the caller's mirrored sessions.
#[utoipa::path(
    get,
    path = "/terminal-sessions",
    tag = "terminal-sessions",
    security(("bearerAuth" = [])),
    responses((status = 200, body = TerminalSessionsResponse), (status = 401), (status = 503))
)]
pub async fn list_terminal_sessions<S: SessionMirror, A: QuewdAuthorizationService>(
    State(state): State<MirrorRouterState<S, A>>,
    authorization: QuewdAuthorizationExtractor<A, UserOnly>,
) -> Response {
    match state
        .service
        .list(&authorization.authorization.macro_user_id)
        .await
    {
        Ok(sessions) => Json(TerminalSessionsResponse { sessions }).into_response(),
        Err(error) => failure(error),
    }
}

/// Replace the caller's list for one computer.
#[utoipa::path(
    put,
    path = "/terminal-sessions",
    tag = "terminal-sessions",
    security(("bearerAuth" = [])),
    request_body = ReplaceTerminalSessionsRequest,
    responses((status = 204), (status = 401), (status = 409), (status = 413), (status = 422), (status = 503))
)]
pub async fn replace_terminal_sessions<S: SessionMirror, A: QuewdAuthorizationService>(
    State(state): State<MirrorRouterState<S, A>>,
    authorization: QuewdAuthorizationExtractor<A, UserOnly>,
    Json(request): Json<ReplaceTerminalSessionsRequest>,
) -> Response {
    match state
        .service
        .replace(
            &authorization.authorization.macro_user_id,
            request.computer,
            request.sessions,
        )
        .await
    {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(error) => failure(error),
    }
}

#[cfg(test)]
mod test;
