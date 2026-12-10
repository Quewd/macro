//! Thin transport adapters for each user's Q thread.

use axum::{
    Json, Router,
    extract::State,
    routing::{get, put},
};
use entity_access::{
    domain::{models::OwnerAccessLevel, ports::EntityAccessService},
    inbound::axum_extractors::AgentSessionAccessLevelExtractor,
};
use quewd_authorization::{ActingUser, MacroAuthorizationExtractor, MacroAuthorizationService};
use serde::Serialize;
use utoipa::ToSchema;

use super::{AgentSessionApiError, AgentSessionRouterState};
use crate::domain::q_thread::QThread;

/// The caller's Q thread routes. Mount at the root.
pub fn agent_q_thread_router<T, Access, Auth, S>(
    state: AgentSessionRouterState<T, Access, Auth>,
) -> Router<S>
where
    T: QThread,
    Access: EntityAccessService,
    Auth: MacroAuthorizationService,
    S: Clone + Send + Sync + 'static,
{
    Router::new()
        .route("/agent-q-thread", get(get_q_thread::<T, Access, Auth>))
        .route(
            "/agent-sessions/{session_id}/q-thread",
            put(put_q_thread::<T, Access, Auth>),
        )
        .with_state(state)
}

/// The caller's one ongoing thread with Q.
#[derive(Debug, Clone, Copy, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct QThreadResponse {
    /// The agent session every device reopens for Q, or `null` before the caller first opens Q.
    pub session_id: Option<uuid::Uuid>,
}

#[utoipa::path(
    get,
    path = "/agent-q-thread",
    tag = "agent-sessions",
    operation_id = "get_agent_q_thread",
    responses(
        (status = 200, body = QThreadResponse),
        (status = 401, body = String),
        (status = 500, body = String),
    )
)]
/// Read the caller's Q thread, so every device reopens the same one.
#[tracing::instrument(skip_all, fields(actor = %caller.acting_entity()), err(Debug))]
pub async fn get_q_thread<
    T: QThread,
    Access: EntityAccessService,
    Auth: MacroAuthorizationService,
>(
    State(state): State<AgentSessionRouterState<T, Access, Auth>>,
    caller: MacroAuthorizationExtractor<Auth, ActingUser>,
) -> Result<Json<QThreadResponse>, AgentSessionApiError> {
    let session = state
        .service
        .thread(&caller.authorization.user.macro_user_id)
        .await?;
    Ok(Json(QThreadResponse {
        session_id: session.map(|session| session.as_uuid()),
    }))
}

#[utoipa::path(
    put,
    path = "/agent-sessions/{session_id}/q-thread",
    tag = "agent-sessions",
    operation_id = "put_agent_q_thread",
    params(("session_id" = uuid::Uuid, Path, description = "ID of the agent session")),
    responses(
        (status = 200, body = QThreadResponse),
        (status = 401, body = String),
        (status = 403, body = String),
        (status = 500, body = String),
    )
)]
/// Make one of the caller's sessions their Q thread. Owner only.
#[tracing::instrument(skip_all, err(Debug))]
pub async fn put_q_thread<
    T: QThread,
    Access: EntityAccessService,
    Auth: MacroAuthorizationService,
>(
    access: AgentSessionAccessLevelExtractor<OwnerAccessLevel, Access, Auth>,
    State(state): State<AgentSessionRouterState<T, Access, Auth>>,
) -> Result<Json<QThreadResponse>, AgentSessionApiError> {
    let session = state
        .service
        .set_thread(&access.entity_access_receipt)
        .await?;
    Ok(Json(QThreadResponse {
        session_id: Some(session.as_uuid()),
    }))
}
