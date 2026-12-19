//! Thin transport adapters for each user's iQ character.

use axum::{Json, Router, extract::State, routing::get};
use entity_access::domain::ports::EntityAccessService;
use quewd_authorization::{ActingUser, QuewdAuthorizationExtractor, QuewdAuthorizationService};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::{AgentSessionApiError, AgentSessionRouterState};
use crate::domain::iq_character::IqCharacter;

/// The caller's iQ character routes. Mount at the root.
pub fn agent_iq_character_router<T, Access, Auth, S>(
    state: AgentSessionRouterState<T, Access, Auth>,
) -> Router<S>
where
    T: IqCharacter,
    Access: EntityAccessService,
    Auth: QuewdAuthorizationService,
    S: Clone + Send + Sync + 'static,
{
    Router::new()
        .route(
            "/agent-iq-character",
            get(get_iq_character::<T, Access, Auth>).put(put_iq_character::<T, Access, Auth>),
        )
        .with_state(state)
}

/// The caller's iQ character.
#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct IqCharacterResponse {
    /// The character, form, face, gear and animal the caller picked, or `null` before they pick one.
    #[schema(value_type = Option<Object>)]
    pub character: Option<serde_json::Value>,
}

/// A new iQ character for the caller.
#[derive(Debug, Clone, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct IqCharacterRequest {
    /// The character to keep: a JSON object of at most 2 KB.
    #[schema(value_type = Object)]
    pub character: serde_json::Value,
}

#[utoipa::path(
    get,
    path = "/agent-iq-character",
    tag = "agent-sessions",
    operation_id = "get_agent_iq_character",
    responses(
        (status = 200, body = IqCharacterResponse),
        (status = 401, body = String),
        (status = 500, body = String),
    )
)]
/// Read the caller's iQ character, so every device shows the same one.
#[tracing::instrument(skip_all, fields(actor = %caller.acting_entity()), err(Debug))]
pub async fn get_iq_character<
    T: IqCharacter,
    Access: EntityAccessService,
    Auth: QuewdAuthorizationService,
>(
    State(state): State<AgentSessionRouterState<T, Access, Auth>>,
    caller: QuewdAuthorizationExtractor<Auth, ActingUser>,
) -> Result<Json<IqCharacterResponse>, AgentSessionApiError> {
    let character = state
        .service
        .character(&caller.authorization.user.macro_user_id)
        .await?;
    Ok(Json(IqCharacterResponse { character }))
}

#[utoipa::path(
    put,
    path = "/agent-iq-character",
    tag = "agent-sessions",
    operation_id = "put_agent_iq_character",
    request_body = IqCharacterRequest,
    responses(
        (status = 200, body = IqCharacterResponse),
        (status = 400, body = String),
        (status = 401, body = String),
        (status = 500, body = String),
    )
)]
/// Save the caller's iQ character for every device.
#[tracing::instrument(skip_all, fields(actor = %caller.acting_entity()), err(Debug))]
pub async fn put_iq_character<
    T: IqCharacter,
    Access: EntityAccessService,
    Auth: QuewdAuthorizationService,
>(
    State(state): State<AgentSessionRouterState<T, Access, Auth>>,
    caller: QuewdAuthorizationExtractor<Auth, ActingUser>,
    Json(request): Json<IqCharacterRequest>,
) -> Result<Json<IqCharacterResponse>, AgentSessionApiError> {
    let character = state
        .service
        .set_character(&caller.authorization.user.macro_user_id, request.character)
        .await?;
    Ok(Json(IqCharacterResponse {
        character: Some(character),
    }))
}
