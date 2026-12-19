use axum::extract::FromRef;
use quewd_authorization::{
    QuewdAuthorizationServiceImpl, QuewdAuthorizationState, NoopQuewdAuthJwtValidator,
};
use s3_client::S3;
use std::sync::Arc;

use crate::config::Config;

pub(crate) type AuthorizationService = QuewdAuthorizationServiceImpl<NoopQuewdAuthJwtValidator>;

#[derive(Clone, FromRef)]
pub struct ApiContext {
    pub db: sqlx::PgPool,
    pub s3_client: S3,
    pub sqs_client: Arc<sqs_client::SQS>,
    pub authorization_state: QuewdAuthorizationState<AuthorizationService>,
    pub config: Arc<Config>,
}
