use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use fusionauth::password::SetPasswordError;
use model::response::{EmptyResponse, ErrorResponse};
use quewd_authorization::{AccountHolderOrInternal, MacroAuthorizationExtractor, is_program_run};
use tokio::time::Instant;

use crate::{
    api::context::{ApiContext, AuthorizationService},
    service::password_login::{
        LOCKOUT_SECONDS, REFUSAL_FLOOR, SetPasswordProof, hold_to_floor, locked_out,
        password_fits, policy_message, set_password_proof, too_many_tries, unavailable,
    },
};

/// Whether the person has chosen a password.
#[derive(serde::Serialize, serde::Deserialize, Debug, utoipa::ToSchema)]
pub struct PasswordStatus {
    /// `false` for an account that has only ever signed in with emailed codes.
    pub has_password: bool,
}

/// Choose or change a password.
#[derive(serde::Deserialize, utoipa::ToSchema)]
pub struct SetPasswordRequest {
    /// The new password. FusionAuth's password policy decides what is allowed.
    pub password: String,
    /// The current password. Not needed right after signing in (with a code,
    /// which is how "forgot password" works).
    pub current_password: Option<String>,
}

fn error(status: StatusCode, message: impl Into<String>) -> Response {
    (
        status,
        Json(ErrorResponse {
            message: message.into().into(),
        }),
    )
        .into_response()
}

/// Whether the calling account has chosen a password
#[utoipa::path(
    get,
    path = "/user/password",
    operation_id = "get_password_status",
    responses(
        (status = 200, body = PasswordStatus),
        (status = 401, body = String),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all)]
pub async fn status_handler(
    State(ctx): State<ApiContext>,
    authorization: MacroAuthorizationExtractor<AuthorizationService, AccountHolderOrInternal>,
) -> Result<Response, Response> {
    let fusion_user_id = &authorization
        .authorization
        .user
        .user_context
        .fusion_user_id;
    let has_password = ctx
        .auth_client
        .user_has_chosen_password(fusion_user_id)
        .await
        .map_err(|e| {
            tracing::error!(error=?e, "unable to read password status");
            error(StatusCode::INTERNAL_SERVER_ERROR, "unable to read password status")
        })?;
    Ok((StatusCode::OK, Json(PasswordStatus { has_password })).into_response())
}

/// Chooses or changes the calling account's password
#[utoipa::path(
    put,
    path = "/user/password",
    operation_id = "put_password",
    request_body = SetPasswordRequest,
    responses(
        (status = 200, body = EmptyResponse),
        (status = 400, body = ErrorResponse),
        (status = 401, body = ErrorResponse),
        (status = 403, body = ErrorResponse),
        (status = 422, body = ErrorResponse),
        (status = 429, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all)]
pub async fn put_handler(
    State(ctx): State<ApiContext>,
    authorization: MacroAuthorizationExtractor<AuthorizationService, AccountHolderOrInternal>,
    headers: HeaderMap,
    Json(req): Json<SetPasswordRequest>,
) -> Result<Response, Response> {
    let started = Instant::now();
    let user = &authorization.authorization.user;
    if is_program_run(user.attribution(), &headers) {
        return Err(error(
            StatusCode::FORBIDDEN,
            "a program cannot change the password",
        ));
    }
    if !password_fits(&req.password) {
        return Err(error(StatusCode::BAD_REQUEST, "invalid password"));
    }
    let fusion_user_id = user.user_context.fusion_user_id.clone();
    let email = user.user_context.user_id.replace("macro|", "").to_lowercase();
    if fusion_user_id.is_empty() || email.is_empty() {
        return Err(error(StatusCode::UNAUTHORIZED, "unauthorized"));
    }

    let fresh = ctx
        .macro_cache_client
        .has_fresh_sign_in(&fusion_user_id)
        .await
        .unwrap_or_else(|e| {
            tracing::error!(error=?e, "unable to read fresh sign-in");
            false
        });

    let proof = set_password_proof(fresh, req.current_password.as_deref());
    let outcome = match proof {
        SetPasswordProof::Missing => {
            return Err(error(
                StatusCode::FORBIDDEN,
                "sign in again, or give your current password",
            ));
        }
        SetPasswordProof::FreshSignIn => {
            ctx.auth_client
                .set_user_password(&fusion_user_id, &req.password)
                .await
        }
        SetPasswordProof::CurrentPassword(current) => {
            // Guessing the current password here is guessing the password,
            // so it takes a slot from the same count sign-in uses.
            let held = match ctx
                .macro_cache_client
                .reserve_password_attempt(&email, LOCKOUT_SECONDS)
                .await
            {
                Ok(held) => held,
                Err(e) => {
                    tracing::error!(error=?e, "unable to count the attempt");
                    hold_to_floor(started, REFUSAL_FLOOR).await;
                    return Err(unavailable().into_response());
                }
            };
            if locked_out(held.saturating_sub(1)) {
                hold_to_floor(started, REFUSAL_FLOOR).await;
                return Err(too_many_tries().into_response());
            }
            ctx.auth_client
                .change_user_password(&email, current, &req.password)
                .await
        }
    };

    match outcome {
        Ok(()) => {
            if matches!(proof, SetPasswordProof::CurrentPassword(_)) {
                // The change already happened; the flag is bookkeeping.
                if let Err(e) = ctx.auth_client.mark_password_chosen(&fusion_user_id).await {
                    tracing::error!(error=?e, "unable to record the chosen password");
                }
                if let Err(e) = ctx.macro_cache_client.clear_password_failures(&email).await {
                    tracing::error!(error=?e, "unable to clear sign-in failures");
                }
            }
            Ok((StatusCode::OK, Json(EmptyResponse {})).into_response())
        }
        Err(SetPasswordError::Rejected(messages)) => {
            release_if_current(&ctx, &proof, &email).await;
            Err(error(
            StatusCode::UNPROCESSABLE_ENTITY,
            policy_message(&messages),
            ))
        }
        Err(SetPasswordError::WrongCurrentPassword) => {
            hold_to_floor(started, REFUSAL_FLOOR).await;
            // 400, not 401: a 401 makes the web client refresh the session and
            // retry, and nothing is wrong with the session.
            Err(error(StatusCode::BAD_REQUEST, "incorrect current password"))
        }
        Err(SetPasswordError::Other(e)) => {
            tracing::error!(error=?e, "unable to set the password");
            release_if_current(&ctx, &proof, &email).await;
            Err(error(StatusCode::INTERNAL_SERVER_ERROR, "unable to set the password"))
        }
    }
}

/// A change that failed for a reason other than a wrong guess gives back the
/// slot it took.
async fn release_if_current(ctx: &ApiContext, proof: &SetPasswordProof<'_>, email: &str) {
    if matches!(proof, SetPasswordProof::CurrentPassword(_))
        && let Err(e) = ctx.macro_cache_client.release_password_attempt(email).await
    {
        tracing::error!(error=?e, "unable to give back the attempt");
    }
}
