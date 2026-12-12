#![recursion_limit = "256"]
mod api;
mod config;
mod domain;
mod outbound;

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

    let config = Config::from_env().context("expected to be able to generate config")?;

    tracing::trace!("initialized config");

    let secretsmanager_client = secretsmanager_client::SecretsManager::new(
        aws_sdk_secretsmanager::Client::new(&quewd_aws_config::get_macro_aws_config().await),
    );

    let jwt_args =
        JwtValidationArgs::new_with_secret_manager(config.environment, &secretsmanager_client)
            .await?;
    let authorization_service = MacroAuthorizationServiceImpl::new(
        MacroAuthJwtValidator::new(jwt_args.clone()),
        InternalAuthConfig {
            api_key: config.internal_api_key.to_string(),
            default_user_id: None,
        },
        quewd_authorization::NoBotAuthorizer,
        quewd_authorization::NoUserApiKeyAuthorizer,
    );
    let authorization_state = MacroAuthorizationState::new(Arc::new(authorization_service));

    let http_client = api::proxy::build_http_client().context("failed to build http client")?;

    let state = api::context::ApiContext {
        authorization_state,
        environment: config.environment,
        logo_service: domain::LogoService::new(outbound::FaviconProvider(
            outbound::remote_image::build_http_client()
                .context("failed to build favicon client")?,
        )),
        http_client,
        jwt_validation_args: jwt_args,
        explore_media: match (
            config.explore_media_s3_endpoint.as_deref(),
            config.explore_media_s3_access_key_id.as_deref(),
            config.explore_media_s3_secret_access_key.as_deref(),
        ) {
            (Some(endpoint), Some(access_key_id), Some(secret_access_key)) => Some(
                api::public_media::ExploreMediaSigner::new(api::public_media::ExploreMediaStore {
                    endpoint,
                    access_key_id,
                    secret_access_key,
                    bucket: config
                        .explore_media_s3_bucket
                        .as_deref()
                        .unwrap_or(api::public_media::DEFAULT_BUCKET),
                })
                .context("failed to load the Explore media subjects")?,
            ),
            _ => None,
        },
    };

    api::setup_and_serve(state, config.port).await?;
    Ok(())
}
