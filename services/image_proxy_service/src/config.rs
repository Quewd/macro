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
    /// S3-compatible endpoint (R2) holding Explore's public media, for
    /// `/public-media/explore`. Unset (or its keys unset), that route answers 503.
    pub explore_media_s3_endpoint: Option<String>,
    /// Access key for `EXPLORE_MEDIA_S3_ENDPOINT` (read-only on the bucket).
    pub explore_media_s3_access_key_id: Option<String>,
    /// Secret for `EXPLORE_MEDIA_S3_ENDPOINT`.
    pub explore_media_s3_secret_access_key: Option<String>,
    /// Bucket of Explore's media; default `media`.
    pub explore_media_s3_bucket: Option<String>,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        quewd_config::ConfigLoader::load::<Config>()
            .context("failed to load image proxy service config")
    }
}
