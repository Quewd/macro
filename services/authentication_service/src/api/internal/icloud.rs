//! Internal iCloud routes the email service calls: the grant a connect
//! attempt stored, and one link's login.

use crate::api::context::{ApiContext, AuthorizationService};
use crate::domain::icloud::IcloudAuthError;
use axum::{
    Json,
    extract::{Query, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use quewd_authorization::{InternalOnly, MacroAuthorizationExtractor};
use uuid::Uuid;

#[derive(serde::Deserialize)]
pub struct GrantRequest {
    attempt_id: Uuid,
    owner: Uuid,
}

pub async fn grant_handler(
    State(ctx): State<ApiContext>,
    _authorization: MacroAuthorizationExtractor<AuthorizationService, InternalOnly>,
    Query(request): Query<GrantRequest>,
) -> Response {
    let Some(service) = ctx.icloud_auth else {
        return StatusCode::NOT_FOUND.into_response();
    };
    match service
        .completed_grant(request.attempt_id, request.owner)
        .await
    {
        Ok(grant) => ([(header::CACHE_CONTROL, "no-store")], Json(grant)).into_response(),
        Err(IcloudAuthError::InvalidAttempt) => StatusCode::FORBIDDEN.into_response(),
        Err(_) => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}

#[derive(serde::Deserialize)]
pub struct LoginRequest {
    link_id: Uuid,
    generation: i64,
    sync_generation: i64,
}

/// The address and app-specific password of one exact link version. Only
/// the internal network reaches it; the answer is never cached.
pub async fn login_handler(
    State(ctx): State<ApiContext>,
    _authorization: MacroAuthorizationExtractor<AuthorizationService, InternalOnly>,
    Query(request): Query<LoginRequest>,
) -> Response {
    let Some(service) = ctx.icloud_auth else {
        return StatusCode::NOT_FOUND.into_response();
    };
    match service
        .login(request.link_id, request.generation, request.sync_generation)
        .await
    {
        Ok(login) => {
            // Borrowed, so the password is never copied out of its zeroized
            // buffer into an intermediate value.
            #[derive(serde::Serialize)]
            struct Login<'a> {
                address: &'a str,
                password: &'a str,
            }
            (
                [(header::CACHE_CONTROL, "no-store")],
                Json(Login {
                    address: &login.address,
                    password: login.password.expose(),
                }),
            )
                .into_response()
        }
        Err(IcloudAuthError::ReauthorizationRequired) => StatusCode::UNAUTHORIZED.into_response(),
        Err(_) => (
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::RETRY_AFTER, "2")],
        )
            .into_response(),
    }
}

#[derive(serde::Deserialize)]
pub struct RevokeRequest {
    grant_id: Uuid,
    generation: i64,
    owner: String,
}

/// Deletes a password version the email service released: the inbox was
/// disconnected or its owner deleted.
pub async fn revoke_handler(
    State(ctx): State<ApiContext>,
    _authorization: MacroAuthorizationExtractor<AuthorizationService, InternalOnly>,
    Json(request): Json<RevokeRequest>,
) -> StatusCode {
    let Some(service) = ctx.icloud_auth else {
        return StatusCode::SERVICE_UNAVAILABLE;
    };
    match service
        .revoke(request.grant_id, request.generation, &request.owner)
        .await
    {
        Ok(()) => StatusCode::NO_CONTENT,
        Err(_) => StatusCode::SERVICE_UNAVAILABLE,
    }
}
