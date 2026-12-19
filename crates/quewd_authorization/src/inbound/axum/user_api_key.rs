use ::axum::{
    extract::FromRef,
    http::{HeaderMap, StatusCode, request::Parts},
};
use rootcause::Report;

use crate::{
    CredentialOrigin, QuewdAuthorizationError, QuewdAuthorizationService, QuewdUserAuthentication,
};

use super::{
    QuewdAuthorizationRejection, QuewdAuthorizationState, authenticated_user,
    log_authorization_failure, rejection, status_rejection,
};

/// Header carrying a user API key.
pub use quewd_auth::credential::USER_API_KEY_HEADER;

pub(super) async fn authorize_user_api_key_request<S, Svc>(
    parts: &Parts,
    state: &S,
) -> Result<QuewdUserAuthentication, QuewdAuthorizationRejection>
where
    QuewdAuthorizationState<Svc>: FromRef<S>,
    Svc: QuewdAuthorizationService,
{
    let api_key = user_api_key(&parts.headers)?;
    let authorization = QuewdAuthorizationState::<Svc>::from_ref(state);
    let authorized = authorization
        .service
        .authorize_user_api_key(&api_key)
        .await
        .map_err(user_api_key_authorization_rejection)?;

    let origin = match authorized.account_manager {
        Some(credential) => CredentialOrigin::AccountManager(credential),
        None => CredentialOrigin::UserApiKey,
    };

    authenticated_user(authorized.user_context, origin)
}

fn user_api_key(headers: &HeaderMap) -> Result<String, QuewdAuthorizationRejection> {
    let header = headers
        .get(USER_API_KEY_HEADER)
        .ok_or_else(|| rejection("unauthorized"))?;
    let key = header.to_str().map_err(|_| rejection("unauthorized"))?;
    if key.trim().is_empty() {
        return Err(rejection("unauthorized"));
    }

    Ok(key.to_owned())
}

fn user_api_key_authorization_rejection(
    error: Report<QuewdAuthorizationError>,
) -> QuewdAuthorizationRejection {
    let rejection = match error.current_context() {
        QuewdAuthorizationError::CredentialsExpired
        | QuewdAuthorizationError::InvalidCredentials
        | QuewdAuthorizationError::ActingUserNotAuthorized
        | QuewdAuthorizationError::BotScopeNotAuthorized => rejection("unauthorized"),
        QuewdAuthorizationError::Unavailable => {
            status_rejection(StatusCode::INTERNAL_SERVER_ERROR, "internal server error")
        }
    };
    log_authorization_failure(&error, "user api key authorization failed");
    rejection
}
