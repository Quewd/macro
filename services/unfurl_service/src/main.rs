#![recursion_limit = "256"]
mod api;
mod config;
mod http_safety;
mod unfurl;
use ::unfurl::{
    domain::service::UnfurlServiceImpl, inbound::axum_router::UnfurlRouterState,
    outbound::ReqwestUnfurlFetcher,
};
use std::sync::Arc;

use anyhow::Context;
use config::Config;
use quewd_auth::middleware::decode_jwt::JwtValidationArgs;
use quewd_authorization::{
    InternalAuthConfig, MacroAuthJwtValidator, MacroAuthorizationServiceImpl,
    MacroAuthorizationState,
};
use quewd_entrypoint::MacroEntrypoint;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    MacroEntrypoint::default().init();

    // Parse our configuration from the environment.
    let config = Config::from_env().context("expected to be able to generate config")?;

    tracing::trace!("initialized config");

    // The shared client serves the legacy bulk-unfurl and proxy routes.
    // Redirects are handled manually so every hop can be checked, while the
    // custom resolver rejects DNS rebinding at connection time.
    let http_client = http_safety::SsrfSafeHttpClient::new()
        .context("failed to build shared safe http client")?;

    // The proxy fetches any public URL, so only signed-in users (or internal
    // callers) may use it; otherwise it is an open proxy for the internet.
    let secretsmanager_client = secretsmanager_client::SecretsManager::new(
        aws_sdk_secretsmanager::Client::new(&quewd_aws_config::get_macro_aws_config().await),
    );
    let jwt_args =
        JwtValidationArgs::new_with_secret_manager(config.environment, &secretsmanager_client)
            .await?;
    let authorization_service = MacroAuthorizationServiceImpl::new(
        MacroAuthJwtValidator::new(jwt_args),
        InternalAuthConfig {
            api_key: config.internal_api_key.to_string(),
            default_user_id: None,
        },
        quewd_authorization::NoBotAuthorizer,
        quewd_authorization::NoUserApiKeyAuthorizer,
    );

    let state = api::context::ApiContext {
        environment: config.environment,
        http_client,
        authorization_state: MacroAuthorizationState::new(Arc::new(authorization_service)),
    };

    // ReqwestUnfurlFetcher owns its own client with redirects disabled to
    // close the SSRF redirect-bypass: a 302 → internal IP must not be
    // followed past the assert_not_internal preflight on the original URL.
    let unfurl_fetcher =
        ReqwestUnfurlFetcher::new().context("failed to build unfurl http client")?;
    let unfurl_state = UnfurlRouterState::new(UnfurlServiceImpl::new(unfurl_fetcher));

    api::setup_and_serve(state, unfurl_state, config.port).await?;
    Ok(())
}
