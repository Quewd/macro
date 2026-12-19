use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use fusionauth::FusionAuthClient;
use fusionauth::password::SetPasswordError;
use model::response::UserTokensResponse;
use model::response::{EmptyResponse, ErrorResponse};
use quewd_authorization::{AccountHolderOrInternal, QuewdAuthorizationExtractor, is_program_run};
use quewd_cache_client::QuewdCache;
use tokio::time::Instant;
use tower_cookies::Cookies;

use crate::{
    api::{
        context::{ApiContext, AuthorizationService},
        utils::{create_access_token_cookie, create_refresh_token_cookie},
    },
    service::password_login::{
        FRESH_SIGN_IN_SECONDS, LOCKOUT_SECONDS, REFUSAL_FLOOR, SetPasswordProof, fresh_proof_hash,
        hold_to_floor, locked_out, new_fresh_proof, password_fits, policy_message,
        set_password_proof, too_many_tries, unavailable,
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
    /// The `fresh_proof` the sign-in handed this device (a password or an
    /// emailed code). It stands in for the current password for a few minutes.
    pub fresh_proof: Option<String>,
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
    authorization: QuewdAuthorizationExtractor<AuthorizationService, AccountHolderOrInternal>,
) -> Result<Response, Response> {
    let fusion_user_id = &authorization.authorization.user.user_context.fusion_user_id;
    let has_password = ctx
        .auth_client
        .user_has_chosen_password(fusion_user_id)
        .await
        .map_err(|e| {
            tracing::error!(error=?e, "unable to read password status");
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "unable to read password status",
            )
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
        (status = 200, body = UserTokensResponse, description = "New tokens: every other session was ended, this one signed in again"),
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
    authorization: QuewdAuthorizationExtractor<AuthorizationService, AccountHolderOrInternal>,
    headers: HeaderMap,
    cookies: Cookies,
    Json(req): Json<SetPasswordRequest>,
) -> Result<Response, Response> {
    let user = &authorization.authorization.user;
    if is_program_run(user.attribution(), &headers) {
        return Err(error(
            StatusCode::FORBIDDEN,
            "a program cannot change the password",
        ));
    }
    let fusion_user_id = user.user_context.fusion_user_id.clone();
    let email = user
        .user_context
        .user_id
        .replace("macro|", "")
        .to_lowercase();
    let deps = ChangePasswordDeps {
        auth_client: &ctx.auth_client,
        cache: &ctx.macro_cache_client,
    };
    match change_password(&deps, &fusion_user_id, &email, req).await? {
        Some(tokens) => {
            cookies.add(create_access_token_cookie(&tokens.access_token));
            cookies.add(create_refresh_token_cookie(&tokens.refresh_token));
            Ok((StatusCode::OK, Json(tokens)).into_response())
        }
        None => Ok((StatusCode::OK, Json(EmptyResponse {})).into_response()),
    }
}

/// What changing a password needs, so it can be tested without the service.
pub(crate) struct ChangePasswordDeps<'a> {
    pub auth_client: &'a FusionAuthClient,
    pub cache: &'a QuewdCache,
}

/// Sets the password after the proof (this device's fresh sign-in, or the
/// current password), then ends every other session. The person who did it
/// is signed in again with the new password, so their own session goes on:
/// those tokens come back as `Some`.
pub(crate) async fn change_password(
    deps: &ChangePasswordDeps<'_>,
    fusion_user_id: &str,
    email: &str,
    req: SetPasswordRequest,
) -> Result<Option<UserTokensResponse>, Response> {
    let started = Instant::now();
    if !password_fits(&req.password) {
        return Err(error(StatusCode::BAD_REQUEST, "invalid password"));
    }
    if fusion_user_id.is_empty() || email.is_empty() {
        return Err(error(StatusCode::UNAUTHORIZED, "unauthorized"));
    }

    let fresh = match req.fresh_proof.as_deref() {
        Some(proof) => deps
            .cache
            .has_fresh_sign_in(fusion_user_id, &fresh_proof_hash(proof))
            .await
            .unwrap_or_else(|e| {
                tracing::error!(error=?e, "unable to read fresh sign-in");
                false
            }),
        None => false,
    };

    let proof = set_password_proof(fresh, req.current_password.as_deref());
    let outcome = match proof {
        SetPasswordProof::Missing => {
            return Err(error(
                StatusCode::FORBIDDEN,
                "sign in again, or give your current password",
            ));
        }
        SetPasswordProof::FreshSignIn => {
            deps.auth_client
                .set_user_password(fusion_user_id, &req.password)
                .await
        }
        SetPasswordProof::CurrentPassword(current) => {
            // Guessing the current password here is guessing the password,
            // so it takes a slot from the same count sign-in uses.
            let held = match deps
                .cache
                .reserve_password_attempt(email, LOCKOUT_SECONDS)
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
            deps.auth_client
                .change_user_password(email, current, &req.password)
                .await
        }
    };

    match outcome {
        Ok(()) => {
            if matches!(proof, SetPasswordProof::CurrentPassword(_)) {
                // The change already happened; the flag is bookkeeping.
                if let Err(e) = deps.auth_client.mark_password_chosen(fusion_user_id).await {
                    tracing::error!(error=?e, "unable to record the chosen password");
                }
                if let Err(e) = deps.cache.clear_password_failures(email).await {
                    tracing::error!(error=?e, "unable to clear sign-in failures");
                }
            } else if let Err(e) = deps.auth_client.mark_password_chosen(fusion_user_id).await {
                tracing::error!(error=?e, "unable to record the chosen password");
            }
            Ok(end_other_sessions(deps, fusion_user_id, email, &req.password).await)
        }
        Err(SetPasswordError::Rejected(messages)) => {
            release_if_current(deps, &proof, email).await;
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
            release_if_current(deps, &proof, email).await;
            Err(error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "unable to set the password",
            ))
        }
    }
}

/// A new password ends every session (a stolen one included), then signs the
/// person back in so their own goes on. If that sign-in fails they are signed
/// out and sign in with the new password.
async fn end_other_sessions(
    deps: &ChangePasswordDeps<'_>,
    fusion_user_id: &str,
    email: &str,
    password: &str,
) -> Option<UserTokensResponse> {
    if let Err(e) = deps
        .auth_client
        .revoke_user_refresh_tokens(fusion_user_id)
        .await
    {
        // Not ending them would leave a stolen session alive; say so loudly.
        tracing::error!(error=?e, "unable to end the other sessions after a password change");
    }
    let session = match deps
        .auth_client
        .password_login_session(email, password)
        .await
    {
        Ok(session) => session,
        Err(e) => {
            tracing::error!(error=?e, "unable to sign back in after a password change");
            return None;
        }
    };
    let (fresh_proof, fresh_hash) = new_fresh_proof();
    if let Err(e) = deps
        .cache
        .mark_fresh_sign_in(fusion_user_id, &fresh_hash, FRESH_SIGN_IN_SECONDS)
        .await
    {
        tracing::error!(error=?e, "unable to mark fresh sign-in");
    }
    Some(UserTokensResponse {
        access_token: session.token,
        refresh_token: session.refresh_token,
        fresh_proof: Some(fresh_proof),
    })
}

/// A change that failed for a reason other than a wrong guess gives back the
/// slot it took.
async fn release_if_current(
    deps: &ChangePasswordDeps<'_>,
    proof: &SetPasswordProof<'_>,
    email: &str,
) {
    if matches!(proof, SetPasswordProof::CurrentPassword(_))
        && let Err(e) = deps.cache.release_password_attempt(email).await
    {
        tracing::error!(error=?e, "unable to give back the attempt");
    }
}
