//! The caller's recording choices for the calls they own.

use super::*;
use crate::domain::models::{CallRecordingSettings, OwnCallRecordingSettings};

/// Why a program may not change recording choices: they decide what is
/// captured of other people, which only the person makes.
const PROGRAM_SETTINGS_REFUSAL: &str = "An agent's program cannot change call recording settings. Tell the user to change them in Quewd's Settings.";

/// Handler for `GET /call/settings`.
#[utoipa::path(
    get,
    operation_id = "get_call_recording_settings",
    path = "/call/settings",
    responses(
        (status = 200, body = OwnCallRecordingSettings),
        (status = 401, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(err, skip_all)]
pub async fn get_recording_settings_handler<
    S: CallService,
    Svc: EntityAccessService,
    Auth: QuewdAuthorizationService,
>(
    State(state): State<CallRouterState<S, Svc, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
) -> Result<Json<OwnCallRecordingSettings>, CallError> {
    let settings = state
        .service
        .get_recording_settings(user.authorization.user.macro_user_id.clone())
        .await?;
    Ok(Json(settings))
}

/// Handler for `PUT /call/settings`. Calls already running keep the choices
/// they started with.
#[utoipa::path(
    put,
    operation_id = "set_call_recording_settings",
    path = "/call/settings",
    request_body = CallRecordingSettings,
    responses(
        (status = 200, body = OwnCallRecordingSettings),
        (status = 401, body = ErrorResponse),
        (status = 403, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(err, skip_all)]
pub async fn set_recording_settings_handler<
    S: CallService,
    Svc: EntityAccessService,
    Auth: QuewdAuthorizationService,
>(
    State(state): State<CallRouterState<S, Svc, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    headers: HeaderMap,
    Json(settings): Json<CallRecordingSettings>,
) -> Result<Json<OwnCallRecordingSettings>, CallError> {
    if is_program_run(user.authorization.user.attribution(), &headers) {
        return Err(CallError::Forbidden(PROGRAM_SETTINGS_REFUSAL.to_string()));
    }
    let settings = state
        .service
        .set_recording_settings(user.authorization.user.macro_user_id.clone(), settings)
        .await?;
    Ok(Json(settings))
}
