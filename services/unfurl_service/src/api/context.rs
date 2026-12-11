use axum::extract::FromRef;
use quewd_authorization::{
    MacroAuthJwtValidator, MacroAuthorizationServiceImpl, MacroAuthorizationState,
};
use quewd_env::Environment;

use crate::http_safety::SsrfSafeHttpClient;

pub type AuthorizationService = MacroAuthorizationServiceImpl<MacroAuthJwtValidator>;

#[derive(Clone, FromRef)]
pub struct ApiContext {
    pub environment: Environment,
    pub http_client: SsrfSafeHttpClient,
    pub authorization_state: MacroAuthorizationState<AuthorizationService>,
}
