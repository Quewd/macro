use crate::{
    api::{
        context::ApiContext,
        utils::{create_access_token_cookie, create_refresh_token_cookie},
    },
    service::password_login::{
        FRESH_SIGN_IN_SECONDS, IP_WINDOW_SECONDS, LOCKOUT_SECONDS, REFUSAL_FLOOR,
        counts_as_failure, hold_to_floor, ip_limited, locked_out, new_fresh_proof, refusal,
        too_many_tries, unavailable,
    },
};
use axum::{
    Json,
    extract::{self, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use fusionauth::{FusionAuthClient, error::FusionAuthClientError};
use model::{
    authentication::login::request::PasswordRequest,
    response::{ErrorResponse, UserTokensResponse},
};
use quewd_cache_client::MacroCache;
use quewd_middleware::tracking::ClientIp;
use sqlx::PgPool;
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
    let deps = PasswordSignInDeps {
        auth_client: &ctx.auth_client,
        cache: &ctx.macro_cache_client,
        db: &ctx.db,
    };
    let tokens = sign_in(&deps, &ip_context.origin_ip().to_string(), req).await?;

    cookies.add(create_access_token_cookie(&tokens.access_token));
    cookies.add(create_refresh_token_cookie(&tokens.refresh_token));
    Ok((StatusCode::OK, Json(tokens)).into_response())
}

/// What password sign-in needs, so it can be tested without the whole service.
pub(crate) struct PasswordSignInDeps<'a> {
    pub auth_client: &'a FusionAuthClient,
    pub cache: &'a MacroCache,
    pub db: &'a PgPool,
}

/// The whole password sign-in: validation, the tries counted, the block list,
/// FusionAuth, then the lock cleared. Returns the tokens or the refusal.
pub(crate) async fn sign_in(
    deps: &PasswordSignInDeps<'_>,
    ip: &str,
    req: PasswordRequest,
) -> Result<UserTokensResponse, Response> {
    let started = Instant::now();

    if !email_validator::is_valid_email(&req.email)
        || !crate::service::password_login::password_fits(&req.password)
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

    // Counted first and decided from the count each request got back, so a
    // burst of parallel guesses cannot all see an empty count. If the count
    // cannot be kept the answer is no, never a free try: the code still works.
    let (attempts, held) = match tokio::try_join!(
        deps.cache.take_password_ip_attempt(ip, IP_WINDOW_SECONDS),
        deps.cache
            .reserve_password_attempt(&lowercase_email, LOCKOUT_SECONDS),
    ) {
        Ok(counts) => counts,
        Err(e) => {
            tracing::error!(error=?e, "unable to count the sign-in attempt");
            hold_to_floor(started, REFUSAL_FLOOR).await;
            return Err(unavailable().into_response());
        }
    };
    // Each count includes this request; the limits are on the ones before it.
    if ip_limited(attempts.saturating_sub(1)) || locked_out(held.saturating_sub(1)) {
        tracing::warn!(
            ip_limited = ip_limited(attempts.saturating_sub(1)),
            locked = locked_out(held.saturating_sub(1)),
            "password sign-in refused: too many tries"
        );
        hold_to_floor(started, REFUSAL_FLOOR).await;
        return Err(too_many_tries().into_response());
    }

    // A blocked address gets the answer a wrong password gets.
    let without_alias = email_validator::remove_email_alias(&lowercase_email)
        .map(|email| email.to_string())
        .unwrap_or_else(|| lowercase_email.clone());
    let blocked = quewd_db_client::blocked_email::get_blocked_emails(
        deps.db,
        &[&lowercase_email, &without_alias],
    )
    .await
    .map_err(|e| {
        tracing::error!(error=?e, "unable to get blocked email");
        (StatusCode::INTERNAL_SERVER_ERROR, "unable to login user").into_response()
    })?;
    if !blocked.is_empty() {
        tracing::warn!("password sign-in for a blocked email");
        return Err(refused(
            deps,
            &lowercase_email,
            started,
            &FusionAuthClientError::IncorrectCode,
        )
        .await);
    }

    let session = match deps
        .auth_client
        .password_login_session(&lowercase_email, &req.password)
        .await
    {
        Ok(session) => session,
        // The password was right but the account is not yet registered to the app.
        Err(FusionAuthClientError::UserNotRegistered) => {
            if let Err(e) = deps
                .auth_client
                .register_user_from_email(&lowercase_email)
                .await
            {
                tracing::error!(error=?e, "unable to register user");
                return Err(refused(deps, &lowercase_email, started, &e).await);
            }
            deps.auth_client
                .password_login_session(&lowercase_email, &req.password)
                .await
                .map_err(|e| {
                    tracing::trace!(error=?e, "unable to login user after registering");
                    refusal(&e).into_response()
                })?
        }
        Err(e) => {
            tracing::trace!(error=?e, "unable to login user");
            return Err(refused(deps, &lowercase_email, started, &e).await);
        }
    };

    // A good sign-in forgets the wrong guesses and counts as a fresh one.
    if let Err(e) = deps.cache.clear_password_failures(&lowercase_email).await {
        tracing::error!(error=?e, "unable to clear sign-in failures");
    }

    let (fresh_proof, fresh_hash) = new_fresh_proof();
    if let Some(user_id) = &session.user_id
        && let Err(e) = deps
            .cache
            .mark_fresh_sign_in(user_id, &fresh_hash, FRESH_SIGN_IN_SECONDS)
            .await
    {
        tracing::error!(error=?e, "unable to mark fresh sign-in");
    }

    Ok(UserTokensResponse {
        access_token: session.token,
        refresh_token: session.refresh_token,
        fresh_proof: Some(fresh_proof),
    })
}

/// Answers a refused sign-in no sooner than the floor. A wrong password
/// keeps the slot it took; any other refusal gives it back.
async fn refused(
    deps: &PasswordSignInDeps<'_>,
    email: &str,
    started: Instant,
    error: &FusionAuthClientError,
) -> Response {
    if !counts_as_failure(error)
        && let Err(e) = deps.cache.release_password_attempt(email).await
    {
        tracing::error!(error=?e, "unable to give back the sign-in slot");
    }
    hold_to_floor(started, REFUSAL_FLOOR).await;
    refusal(error).into_response()
}
