#[cfg(test)]
mod test;

use ::quewd_auth::{
    error::QuewdAuthError,
    middleware::decode_jwt::{self, JwtToken, JwtValidationArgs},
};
use rootcause::Report;
use tracing::Level;

use crate::domain::{
    models::{CredentialOrigin, QuewdAuthorizationError, ValidatedCredential, ValidatedIdentity},
    ports::JwtValidator,
};

/// JWT validator backed by the shared `macro_auth` validation implementation.
///
/// The adapter delegates all cryptographic and claims validation to
/// [`decode_jwt::handler`] and converts validated token claims into the
/// authorization domain model.
#[derive(Clone)]
pub struct QuewdAuthJwtValidator {
    jwt_validation_args: JwtValidationArgs,
}

impl QuewdAuthJwtValidator {
    /// Create a validator with resolved Quewd authentication configuration.
    pub fn new(jwt_validation_args: JwtValidationArgs) -> Self {
        Self {
            jwt_validation_args,
        }
    }
}

impl JwtValidator for QuewdAuthJwtValidator {
    #[tracing::instrument(err(level = Level::DEBUG), skip(self, jwt))]
    fn validate_credential(
        &self,
        jwt: &str,
    ) -> Result<ValidatedCredential, Report<QuewdAuthorizationError>> {
        decode_jwt::handler(&self.jwt_validation_args, jwt)
            .map(identity_from_token)
            .map_err(validation_error)
    }
}

fn identity_from_token(token: JwtToken) -> ValidatedCredential {
    let origin = match &token {
        JwtToken::QuewdAccessToken(_) => CredentialOrigin::Session,
        JwtToken::QuewdApiToken(token) if token.agent_scope.is_some() => {
            CredentialOrigin::ScopedQuewdApiJwt
        }
        JwtToken::QuewdApiToken(_) => CredentialOrigin::QuewdApiJwt,
    };
    let (user_id, fusion_user_id, organization_id, agent_id, agent_via, routine_id) = match token {
        JwtToken::QuewdAccessToken(token) => (
            token.macro_user_id,
            token.root_macro_id.unwrap_or(token.fusion_user_id),
            token.macro_organization_id,
            None,
            None,
            None,
        ),
        JwtToken::QuewdApiToken(token) => (
            token.macro_user_id,
            token.fusion_user_id,
            token.macro_organization_id,
            token.agent_id.map(bot_id::BotId::new_from_uuid),
            token.agent_id.and(token.agent_via),
            token.routine_id,
        ),
    };

    ValidatedCredential {
        origin,
        identity: ValidatedIdentity {
            agent_id,
            agent_via,
            routine_id,
            user_id,
            fusion_user_id,
            organization_id,
            permissions: None,
        },
    }
}

fn validation_error(error: QuewdAuthError) -> Report<QuewdAuthorizationError> {
    let authorization_error = match &error {
        QuewdAuthError::JwtExpired => QuewdAuthorizationError::CredentialsExpired,
        _ => QuewdAuthorizationError::InvalidCredentials,
    };

    Report::new(error).context(authorization_error)
}
