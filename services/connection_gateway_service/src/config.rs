use anyhow::Context;
use quewd_auth::InternalApiKey;
pub use quewd_env::Environment;
use quewd_env_var::env_vars;
use secretsmanager_client::LocalOrRemoteSecret;

env_vars! {
    pub struct QuewdDbUrl;
    pub struct RedisHost;
}

/// The configuration parameters for the application.
///
/// These can either be passed on the command line, or pulled from environment variables.
/// The latter is preferred as environment variables are one of the recommended ways to
/// populate the Docker container
///
/// See `.env.sample` in cognitive-workspace root for details.
#[derive(quewd_config::QuewdConfig)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub struct Config {
    /// The port the service is running on
    #[macro_config_default(8080)]
    pub port: usize,
    /// The environment we are in
    #[macro_config_default(Environment::new_or_prod())]
    pub environment: Environment,
    pub redis_host: RedisHost,
    pub quewd_db_url: LocalOrRemoteSecret<QuewdDbUrl>,
    /// The internal api key
    pub internal_api_key: InternalApiKey,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        quewd_config::ConfigLoader::load::<Config>()
            .context("failed to load connection gateway config")
    }
}
