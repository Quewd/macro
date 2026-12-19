//! Thin transport adapters for merged past chats.

use axum::{Json, Router, extract::State, routing::get};
use chrono::{DateTime, Utc};
use entity_access::{
    domain::{
        models::{EntityAccessReceipt, OwnerAccessLevel},
        ports::EntityAccessService,
    },
    inbound::axum_extractors::AgentSessionAccessLevelExtractor,
};
use quewd_authorization::QuewdAuthorizationService;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::{AgentSessionApiError, AgentSessionRouterState};
use crate::domain::session_merge::{MergeSuggestion, SessionMerge, SessionMerges, SessionMerging};

/// The merges around one session. Mount at the root.
pub fn agent_session_merge_router<T, Access, Auth, S>(
    state: AgentSessionRouterState<T, Access, Auth>,
) -> Router<S>
where
    T: SessionMerging,
    Access: EntityAccessService,
    Auth: QuewdAuthorizationService,
    S: Clone + Send + Sync + 'static,
{
    Router::new()
        .route(
            "/agent-sessions/{session_id}/merges",
            get(get_session_merges::<T, Access, Auth>)
                .post(answer_session_merge::<T, Access, Auth>)
                .delete(undo_session_merges::<T, Access, Auth>),
        )
        .with_state(state)
}

/// A chat on the other side of a merge.
#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct MergedSessionResponse {
    /// The chat.
    pub session_id: uuid::Uuid,
    /// Its title.
    pub name: String,
    /// When the two were merged.
    pub merged_at: DateTime<Utc>,
}

/// A past chat the person is asked about.
#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct MergeSuggestionResponse {
    /// The suggestion, to answer it with.
    pub id: uuid::Uuid,
    /// The past chat.
    pub session_id: uuid::Uuid,
    /// Its title.
    pub name: String,
    /// When it started.
    pub created_at: DateTime<Utc>,
}

/// The person's answer to a suggestion.
#[derive(Debug, Clone, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AnswerMergeSuggestionRequest {
    /// The suggestion answered.
    pub suggestion_id: uuid::Uuid,
    /// Yes merges the past chat into this one. No keeps the two from ever being
    /// suggested to each other again.
    pub merge: bool,
}

/// The live merges around a session, and the one suggested.
#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SessionMergesResponse {
    /// Past chats merged into this one, oldest merge first.
    pub merged_in: Vec<MergedSessionResponse>,
    /// The chat this one was merged into, while it is put away.
    pub merged_into: Option<MergedSessionResponse>,
    /// A past chat that looks like the same work, until the person answers.
    pub suggestion: Option<MergeSuggestionResponse>,
}

impl SessionMergesResponse {
    fn new(merges: SessionMerges, suggestion: Option<MergeSuggestion>) -> Self {
        let merged_in = |merge: SessionMerge| MergedSessionResponse {
            session_id: merge.merged_id.as_uuid(),
            name: merge.merged_name,
            merged_at: merge.merged_at,
        };
        let merged_into = |merge: SessionMerge| MergedSessionResponse {
            session_id: merge.survivor_id.as_uuid(),
            name: merge.survivor_name,
            merged_at: merge.merged_at,
        };
        Self {
            merged_in: merges.merged_in.into_iter().map(merged_in).collect(),
            merged_into: merges.merged_into.map(merged_into),
            suggestion: suggestion.map(|suggestion| MergeSuggestionResponse {
                id: suggestion.id,
                session_id: suggestion.past_id.as_uuid(),
                name: suggestion.past_name,
                created_at: suggestion.past_created_at,
            }),
        }
    }
}

#[utoipa::path(
    get,
    path = "/agent-sessions/{session_id}/merges",
    tag = "agent-sessions",
    operation_id = "get_agent_session_merges",
    params(("session_id" = uuid::Uuid, Path, description = "ID of the agent session")),
    responses(
        (status = 200, body = SessionMergesResponse),
        (status = 401, body = String),
        (status = 403, body = String),
        (status = 500, body = String),
    )
)]
/// Read which past chats were merged into a session, where it went itself, and the past chat
/// suggested for it. Owner only: the titles are of the owner's other chats.
#[tracing::instrument(skip_all, err(Debug))]
pub async fn get_session_merges<
    T: SessionMerging,
    Access: EntityAccessService,
    Auth: QuewdAuthorizationService,
>(
    access: AgentSessionAccessLevelExtractor<OwnerAccessLevel, Access, Auth>,
    State(state): State<AgentSessionRouterState<T, Access, Auth>>,
) -> Result<Json<SessionMergesResponse>, AgentSessionApiError> {
    current_merges(state.service.as_ref(), &access.entity_access_receipt).await
}

async fn current_merges<T: SessionMerging>(
    service: &T,
    access: &EntityAccessReceipt<OwnerAccessLevel>,
) -> Result<Json<SessionMergesResponse>, AgentSessionApiError> {
    Ok(Json(SessionMergesResponse::new(
        service.merges(access).await?,
        service.suggestion(access).await?,
    )))
}

#[utoipa::path(
    post,
    path = "/agent-sessions/{session_id}/merges",
    tag = "agent-sessions",
    operation_id = "answer_agent_session_merge",
    params(("session_id" = uuid::Uuid, Path, description = "ID of the agent session")),
    request_body = AnswerMergeSuggestionRequest,
    responses(
        (status = 200, body = SessionMergesResponse),
        (status = 401, body = String),
        (status = 403, body = String),
        (status = 500, body = String),
    )
)]
/// Answer the past chat suggested for a session. Owner only. A yes merges it only while every
/// rule still holds, so the answer is the merges there are now: the past chat is among them
/// when it was merged.
#[tracing::instrument(skip_all, err(Debug))]
pub async fn answer_session_merge<
    T: SessionMerging,
    Access: EntityAccessService,
    Auth: QuewdAuthorizationService,
>(
    access: AgentSessionAccessLevelExtractor<OwnerAccessLevel, Access, Auth>,
    State(state): State<AgentSessionRouterState<T, Access, Auth>>,
    Json(request): Json<AnswerMergeSuggestionRequest>,
) -> Result<Json<SessionMergesResponse>, AgentSessionApiError> {
    let access = &access.entity_access_receipt;
    state
        .service
        .answer(access, request.suggestion_id, request.merge)
        .await?;
    current_merges(state.service.as_ref(), access).await
}

#[utoipa::path(
    delete,
    path = "/agent-sessions/{session_id}/merges",
    tag = "agent-sessions",
    operation_id = "undo_agent_session_merges",
    params(("session_id" = uuid::Uuid, Path, description = "ID of the agent session")),
    responses(
        (status = 200, body = SessionMergesResponse),
        (status = 401, body = String),
        (status = 403, body = String),
        (status = 500, body = String),
    )
)]
/// Put back every past chat merged into a session. Owner only. Safe to repeat. Answers with
/// the merges left.
#[tracing::instrument(skip_all, err(Debug))]
pub async fn undo_session_merges<
    T: SessionMerging,
    Access: EntityAccessService,
    Auth: QuewdAuthorizationService,
>(
    access: AgentSessionAccessLevelExtractor<OwnerAccessLevel, Access, Auth>,
    State(state): State<AgentSessionRouterState<T, Access, Auth>>,
) -> Result<Json<SessionMergesResponse>, AgentSessionApiError> {
    state.service.undo(&access.entity_access_receipt).await?;
    current_merges(state.service.as_ref(), &access.entity_access_receipt).await
}
