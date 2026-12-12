use anyhow::Context;
use quewd_auth::InternalApiKey;

pub use quewd_env::Environment;

/// The configuration parameters for the application.
#[derive(quewd_config::MacroConfig)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub struct Config {
    /// The port to listen on.
    #[macro_config_default(8080)]
    pub port: usize,
    /// The environment we are in.
    #[macro_config_default(Environment::new_or_prod())]
    pub environment: Environment,
    /// The internal API key used to authorize service requests.
    pub internal_api_key: InternalApiKey,
    /// The media CDN's signing key, for Explore's public media
    /// (`/public-media/explore`). Unset, that route answers 503.
    pub explore_media_cdn_signing_key: Option<String>,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        quewd_config::ConfigLoader::load::<Config>()
            .context("failed to load image proxy service config")
    }
}
