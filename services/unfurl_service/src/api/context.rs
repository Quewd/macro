use axum::extract::FromRef;
use quewd_authorization::{
    QuewdAuthJwtValidator, QuewdAuthorizationServiceImpl, QuewdAuthorizationState,
};
use quewd_env::Environment;

use crate::http_safety::SsrfSafeHttpClient;

pub type AuthorizationService = QuewdAuthorizationServiceImpl<QuewdAuthJwtValidator>;

#[derive(Clone, FromRef)]
pub struct ApiContext {
    pub environment: Environment,
    pub http_client: SsrfSafeHttpClient,
    pub authorization_state: QuewdAuthorizationState<AuthorizationService>,
}
