use crate::{
    api::{
        context::ApiContext,
        utils::{create_access_token_cookie, create_refresh_token_cookie},
    },
    service::password_login::{
        FRESH_SIGN_IN_SECONDS, IP_WINDOW_SECONDS, LOCKOUT_SECONDS, REFUSAL_FLOOR, counts_as_failure,
        hold_to_floor, ip_limited, locked_out, refusal, too_many_tries,
    },
};
use axum::{
    Json,
    extract::{self, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use fusionauth::error::FusionAuthClientError;
use model::{
    authentication::login::request::PasswordRequest,
    response::{ErrorResponse, UserTokensResponse},
};
use quewd_middleware::tracking::ClientIp;
use tokio::time::Instant;
use tower_cookies::Cookies;

#[cfg(test)]
mod test;

/// Performs a password login
///
/// A wrong password and an address with no account get the same answer after
/// the same wait. Ten wrong passwords lock the address for 15 minutes; one
/// network address may try 30 times a minute.
#[utoipa::path(
        post,
        operation_id = "password_login",
        path = "/login/password",
        responses(
            (status = 200, body=UserTokensResponse),
            (status = 400, body=ErrorResponse),
            (status = 401, body=ErrorResponse),
            (status = 429, body=ErrorResponse),
            (status = 500, body=ErrorResponse),
        )
    )]
#[tracing::instrument(skip(ctx, req, ip_context), fields(client_ip=%ip_context), err(Debug))]
pub async fn handler(
    State(ctx): State<ApiContext>,
    ip_context: ClientIp,
    cookies: Cookies,
    extract::Json(req): extract::Json<PasswordRequest>,
) -> Result<Response, Response> {
    let started = Instant::now();

    if !email_validator::is_valid_email(&req.email) || !crate::service::password_login::password_fits(&req.password)
    {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(ErrorResponse {
                message: "invalid email or password".into(),
            }),
        )
            .into_response());
    }

    // All emails in fusionauth are stored lowercase
    let lowercase_email = req.email.to_lowercase();
    let ip = ip_context.origin_ip().to_string();

    // Counted before the check so a flood is refused, not served.
    let attempts = ctx
        .macro_cache_client
        .get_password_ip_attempts(&ip)
        .await
        .unwrap_or_else(|e| {
            tracing::error!(error=?e, "unable to read sign-in attempts");
            0
        });
    let failures = ctx
        .macro_cache_client
        .get_password_failures(&lowercase_email)
        .await
        .unwrap_or_else(|e| {
            tracing::error!(error=?e, "unable to read sign-in failures");
            0
        });
    if ip_limited(attempts) || locked_out(failures) {
        tracing::warn!(ip_limited = ip_limited(attempts), locked = locked_out(failures), "password sign-in refused: too many tries");
        hold_to_floor(started, REFUSAL_FLOOR).await;
        return Err(too_many_tries().into_response());
    }
    if let Err(e) = ctx
        .macro_cache_client
        .increment_password_ip_attempts(&ip, IP_WINDOW_SECONDS)
        .await
    {
        tracing::error!(error=?e, "unable to count sign-in attempt");
    }

    // A blocked address gets the answer a wrong password gets.
    let without_alias = email_validator::remove_email_alias(&lowercase_email)
        .map(|email| email.to_string())
        .unwrap_or_else(|| lowercase_email.clone());
    let blocked = quewd_db_client::blocked_email::get_blocked_emails(
        &ctx.db,
        &[&lowercase_email, &without_alias],
    )
    .await
    .map_err(|e| {
        tracing::error!(error=?e, "unable to get blocked email");
        (StatusCode::INTERNAL_SERVER_ERROR, "unable to login user").into_response()
    })?;
    if !blocked.is_empty() {
        tracing::warn!("password sign-in for a blocked email");
        return Err(refused(&ctx, &lowercase_email, started, &FusionAuthClientError::IncorrectCode)
            .await);
    }

    let session = match ctx
        .auth_client
        .password_login_session(&lowercase_email, &req.password)
        .await
    {
        Ok(session) => session,
        // The password was right but the account is not yet registered to the app.
        Err(FusionAuthClientError::UserNotRegistered) => {
            if let Err(e) = ctx
                .auth_client
                .register_user_from_email(&lowercase_email)
                .await
            {
                tracing::error!(error=?e, "unable to register user");
                return Err(refused(&ctx, &lowercase_email, started, &e).await);
            }
            ctx.auth_client
                .password_login_session(&lowercase_email, &req.password)
                .await
                .map_err(|e| {
                    tracing::trace!(error=?e, "unable to login user after registering");
                    refusal(&e).into_response()
                })?
        }
        Err(e) => {
            tracing::trace!(error=?e, "unable to login user");
            return Err(refused(&ctx, &lowercase_email, started, &e).await);
        }
    };

    // A good sign-in forgets the wrong guesses and counts as a fresh one.
    if let Err(e) = ctx
        .macro_cache_client
        .clear_password_failures(&lowercase_email)
        .await
    {
        tracing::error!(error=?e, "unable to clear sign-in failures");
    }
    if let Some(user_id) = &session.user_id
        && let Err(e) = ctx
            .macro_cache_client
            .mark_fresh_sign_in(user_id, FRESH_SIGN_IN_SECONDS)
            .await
    {
        tracing::error!(error=?e, "unable to mark fresh sign-in");
    }

    cookies.add(create_access_token_cookie(&session.token));
    cookies.add(create_refresh_token_cookie(&session.refresh_token));

    Ok((
        StatusCode::OK,
        Json(UserTokensResponse {
            access_token: session.token,
            refresh_token: session.refresh_token,
        }),
    )
        .into_response())
}

/// Counts a wrong password, then answers it no sooner than the floor.
async fn refused(
    ctx: &ApiContext,
    email: &str,
    started: Instant,
    error: &FusionAuthClientError,
) -> Response {
    if counts_as_failure(error)
        && let Err(e) = ctx
            .macro_cache_client
            .increment_password_failures(email, LOCKOUT_SECONDS)
            .await
    {
        tracing::error!(error=?e, "unable to count sign-in failure");
    }
    hold_to_floor(started, REFUSAL_FLOOR).await;
    refusal(error).into_response()
}
