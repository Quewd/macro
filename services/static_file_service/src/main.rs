#![recursion_limit = "256"]
#[used]
static RELEASE_TIMING_MARK: &str = "release-timing-probe";
use anyhow::Context;
use quewd_auth::middleware::decode_jwt::JwtValidationArgs;
use quewd_entrypoint::MacroEntrypoint;

mod api;
mod config;
mod model;
mod service;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    MacroEntrypoint::default().init();

    let aws_config = quewd_aws_config::get_macro_aws_config().await;
    let secretsmanager_client = secretsmanager_client::SecretsManager::new(
        aws_sdk_secretsmanager::Client::new(&aws_config),
    );

    let config = config::Config::from_env().context("missing environment variables")?;

    let jwt_validation_args =
        JwtValidationArgs::new_with_secret_manager(config.environment, &secretsmanager_client)
            .await?;

    api::setup_and_serve(config, jwt_validation_args).await?;
    Ok(())
}
