#![deny(missing_docs)]

//! This crate creates a standard way to make AWS configs.

pub use aws_config::SdkConfig;
use quewd_env_var::maybe_env_var;

maybe_env_var! {
    #[derive(Clone)]
    pub struct LocalAwsUrl;
}

maybe_env_var! {
    /// Access key id that signs the links LocalStack serves. With
    /// `LOCAL_AWS_SIGNING_SECRET_ACCESS_KEY`; both unset keeps the public test pair.
    #[derive(Clone)]
    pub struct LocalAwsSigningAccessKeyId;
}

maybe_env_var! {
    /// Secret that signs the links LocalStack serves (see [`local_aws_config`]).
    #[derive(Clone)]
    pub struct LocalAwsSigningSecretAccessKey;
}

maybe_env_var! {
    /// Browser-facing LocalStack endpoint, including any reverse-proxy path prefix.
    #[derive(Clone)]
    pub struct LocalAwsPublicUrl;
}

maybe_env_var! {
    /// The one switch that moves object storage (S3 only) off LocalStack while
    /// queues, tables and keys stay where `LOCAL_AWS_URL` points.
    /// Unset: unchanged. `aws`: real Amazon S3 with the default credential
    /// chain (instance role). An `https://` URL: that S3-compatible endpoint,
    /// e.g. Cloudflare R2 `https://<account-id>.r2.cloudflarestorage.com`.
    #[derive(Clone)]
    pub struct ObjectStorageEndpoint;
}

maybe_env_var! {
    /// Region for `OBJECT_STORAGE_ENDPOINT`. Defaults: `us-east-1` for `aws`, `auto` otherwise.
    #[derive(Clone)]
    pub struct ObjectStorageRegion;
}

maybe_env_var! {
    /// Access key for an `https://` `OBJECT_STORAGE_ENDPOINT` (R2 API token).
    #[derive(Clone)]
    pub struct ObjectStorageAccessKeyId;
}

maybe_env_var! {
    /// Secret for an `https://` `OBJECT_STORAGE_ENDPOINT` (R2 API token).
    #[derive(Clone)]
    pub struct ObjectStorageSecretAccessKey;
}

maybe_env_var! {
    /// The one switch that moves outgoing email (SES v2 only) off LocalStack,
    /// whose community edition has no SES v2. An http(s) URL of a server that
    /// answers SES v2 `SendEmail`. Unset: unchanged.
    #[derive(Clone)]
    pub struct SesEndpoint;
}

/// `config` for an SES v2 client: at `endpoint` when one is given. Anything
/// that is not an http(s) URL is refused, so a typo cannot silently drop mail.
pub fn ses_config_at(
    config: &aws_config::SdkConfig,
    endpoint: Option<&str>,
) -> Result<aws_config::SdkConfig, String> {
    match endpoint.map(str::trim).filter(|v| !v.is_empty()) {
        None => Ok(config.clone()),
        Some(url) if url.starts_with("https://") || url.starts_with("http://") => Ok(config
            .clone()
            .into_builder()
            .endpoint_url(url.trim_end_matches('/'))
            .build()),
        Some(other) => Err(format!(
            "SES_ENDPOINT must be an http(s) URL, got `{other}`"
        )),
    }
}

/// `config` for an SES v2 client, honouring `SES_ENDPOINT`. Panics on an
/// invalid value at startup.
pub fn ses_config(config: &aws_config::SdkConfig) -> aws_config::SdkConfig {
    ses_config_at(config, SesEndpoint::new().as_ref().map(|v| v.as_ref()))
        .unwrap_or_else(|e| panic!("{e}"))
}

/// Where S3 objects live, decided by `OBJECT_STORAGE_ENDPOINT`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ObjectStorage {
    /// Same as `get_macro_aws_config` (LocalStack when `LOCAL_AWS_URL` is set).
    Default,
    /// Real Amazon S3, default credential chain.
    Aws {
        /// AWS region of the buckets.
        region: String,
    },
    /// An S3-compatible endpoint such as Cloudflare R2.
    Endpoint {
        /// Endpoint URL.
        url: String,
        /// Signing region (`auto` for R2).
        region: String,
    },
}

impl ObjectStorage {
    /// Parses the switch value. Anything that is not `aws` or an http(s) URL
    /// is refused, so a typo cannot silently fall back to LocalStack.
    pub fn parse(endpoint: Option<&str>, region: Option<&str>) -> Result<Self, String> {
        match endpoint.map(str::trim).filter(|v| !v.is_empty()) {
            None => Ok(Self::Default),
            Some("aws") => Ok(Self::Aws {
                region: region.unwrap_or("us-east-1").to_owned(),
            }),
            Some(url) if url.starts_with("https://") || url.starts_with("http://") => {
                Ok(Self::Endpoint {
                    url: url.trim_end_matches('/').to_owned(),
                    region: region.unwrap_or("auto").to_owned(),
                })
            }
            Some(other) => Err(format!(
                "OBJECT_STORAGE_ENDPOINT must be `aws` or an https:// URL, got `{other}`"
            )),
        }
    }

    /// Reads the switch from the environment. Panics on an invalid value at startup.
    pub fn from_env() -> Self {
        let endpoint = ObjectStorageEndpoint::new();
        let region = ObjectStorageRegion::new();
        Self::parse(
            endpoint.as_ref().map(|v| v.as_ref()),
            region.as_ref().map(|v| v.as_ref()),
        )
        .unwrap_or_else(|e| panic!("{e}"))
    }

    /// True when objects live outside LocalStack, so URLs must not be rewritten.
    pub fn is_remote(&self) -> bool {
        !matches!(self, Self::Default)
    }
}

/// Real AWS with the server's instance role. The stack's env holds
/// LocalStack's dummy `AWS_ACCESS_KEY_ID=test` for everything else, which the
/// default chain would pick first, so credentials come from IMDS only.
async fn real_aws_config(region: String) -> aws_config::SdkConfig {
    real_aws_config_with(region, aws_config::imds::Client::builder().build()).await
}

/// [`real_aws_config`] with a given IMDS client (tests point it at a mock).
async fn real_aws_config_with(
    region: String,
    imds: aws_config::imds::Client,
) -> aws_config::SdkConfig {
    aws_config::defaults(aws_config::BehaviorVersion::latest())
        .region(aws_config::Region::new(region))
        .credentials_provider(
            aws_config::imds::credentials::ImdsCredentialsProvider::builder()
                .imds_client(imds)
                .build(),
        )
        .load()
        .await
}

/// AWS config for the queue that receives object-storage events. Real AWS in
/// the bucket region with `OBJECT_STORAGE_ENDPOINT=aws` (S3 can only notify a
/// real queue); otherwise the same as [`get_macro_aws_config`].
pub async fn object_storage_events_aws_config() -> aws_config::SdkConfig {
    match ObjectStorage::from_env() {
        ObjectStorage::Aws { region } => real_aws_config(region).await,
        _ => get_macro_aws_config().await,
    }
}

/// Creates an S3 client
#[cfg(feature = "s3")]
pub async fn s3_client() -> aws_sdk_s3::Client {
    let storage = ObjectStorage::from_env();
    let credentials = match &storage {
        ObjectStorage::Endpoint { .. } => Some((
            ObjectStorageAccessKeyId::new()
                .expect("OBJECT_STORAGE_ACCESS_KEY_ID is required with an endpoint URL")
                .as_ref()
                .to_owned(),
            ObjectStorageSecretAccessKey::new()
                .expect("OBJECT_STORAGE_SECRET_ACCESS_KEY is required with an endpoint URL")
                .as_ref()
                .to_owned(),
        )),
        _ => None,
    };
    s3_client_for(storage, credentials).await
}

/// Creates an S3 client for the given object storage. `credentials` (access
/// key, secret) are used only with [`ObjectStorage::Endpoint`].
#[cfg(feature = "s3")]
pub async fn s3_client_for(
    storage: ObjectStorage,
    credentials: Option<(String, String)>,
) -> aws_sdk_s3::Client {
    let (sdk_config, path_style) = match storage {
        ObjectStorage::Default => (get_macro_aws_config().await, is_local_aws()),
        ObjectStorage::Aws { region } => (real_aws_config(region).await, false),
        ObjectStorage::Endpoint { url, region } => {
            let (key, secret) =
                credentials.expect("an endpoint URL needs an access key and secret");
            (
                aws_config::defaults(aws_config::BehaviorVersion::latest())
                    .region(aws_config::Region::new(region))
                    .endpoint_url(url)
                    .credentials_provider(aws_sdk_s3::config::Credentials::new(
                        key,
                        secret,
                        None,
                        None,
                        "object-storage-endpoint",
                    ))
                    .load()
                    .await,
                // Path style needs no per-bucket DNS; R2 and S3 both accept it.
                true,
            )
        }
    };
    let s3_config = aws_sdk_s3::config::Builder::from(&sdk_config)
        .force_path_style(path_style)
        .build();
    aws_sdk_s3::Client::from_conf(s3_config)
}

/// Creates an SQS client
#[cfg(feature = "sqs")]
pub async fn sqs_client() -> aws_sdk_sqs::Client {
    aws_sdk_sqs::Client::new(&get_macro_aws_config().await)
}

/// Creates a aws_config to use.
/// If you provide `LOCAL_AWS_URL` environment variable we create a local aws
/// config with test credentials.
/// Otherwise we load normally.
pub async fn get_macro_aws_config() -> aws_config::SdkConfig {
    if let Some(local_aws_url) = LocalAwsUrl::new() {
        local_aws_config(local_aws_url.as_ref()).await
    } else {
        aws_config::defaults(aws_config::BehaviorVersion::latest())
            .region("us-east-1")
            .load()
            .await
    }
}

/// Creates an AWS SDK config pointed at a LocalStack endpoint.
///
/// Links this config presigns are only as hard to forge as its secret. The SDK's
/// built-in test credentials are public, so when `LOCAL_AWS_SIGNING_ACCESS_KEY_ID`
/// and `LOCAL_AWS_SIGNING_SECRET_ACCESS_KEY` are both set they are used instead,
/// and the file-link verifier in front of LocalStack checks against that secret.
/// LocalStack itself accepts any credentials. Neither set: the test credentials.
/// Only one set: panics at startup, so a half-set pair cannot silently sign with
/// the public secret.
pub async fn local_aws_config(local_aws_url: &str) -> aws_config::SdkConfig {
    let key_id = LocalAwsSigningAccessKeyId::new();
    let secret = LocalAwsSigningSecretAccessKey::new();
    let signing = local_signing_credentials_from(
        key_id.as_ref().map(|v| v.as_ref()),
        secret.as_ref().map(|v| v.as_ref()),
    )
    .unwrap_or_else(|e| panic!("{e}"));
    let loader = aws_config::defaults(aws_config::BehaviorVersion::latest())
        .region("us-east-1")
        .endpoint_url(local_aws_url);
    let loader = match signing {
        Some((key, secret)) => loader.credentials_provider(local_signing_credentials(key, secret)),
        None => loader.test_credentials(),
    };
    loader.load().await
}

/// The signing key pair for links LocalStack serves, from the two env values.
/// `Ok(None)` when neither is set (the public test credentials apply).
fn local_signing_credentials_from(
    access_key_id: Option<&str>,
    secret_access_key: Option<&str>,
) -> Result<Option<(String, String)>, String> {
    fn clean(v: Option<&str>) -> Option<&str> {
        v.map(str::trim).filter(|v| !v.is_empty())
    }
    match (clean(access_key_id), clean(secret_access_key)) {
        (None, None) => Ok(None),
        (Some(id), Some(secret)) => Ok(Some((id.to_owned(), secret.to_owned()))),
        _ => Err(
            "LOCAL_AWS_SIGNING_ACCESS_KEY_ID and LOCAL_AWS_SIGNING_SECRET_ACCESS_KEY must be set together"
                .to_owned(),
        ),
    }
}

fn local_signing_credentials(key: String, secret: String) -> aws_credential_types::provider::SharedCredentialsProvider {
    aws_credential_types::provider::SharedCredentialsProvider::new(
        aws_credential_types::Credentials::new(key, secret, None, None, "local-aws-signing"),
    )
}

/// Returns if the aws config is local or not
pub fn is_local_aws() -> bool {
    LocalAwsUrl::new().is_some()
}

/// True when S3 objects live in LocalStack: `LOCAL_AWS_URL` is set and
/// `OBJECT_STORAGE_ENDPOINT` has not moved storage elsewhere. Use this, not
/// [`is_local_aws`], to allow for objects a local stack never made and to keep
/// every stored object. Never skip a copy or upload on it: a self-hosted stack
/// keeps its real files there.
pub fn is_local_object_storage() -> bool {
    is_local_object_storage_given(is_local_aws(), &ObjectStorage::from_env())
}

fn is_local_object_storage_given(local_aws: bool, storage: &ObjectStorage) -> bool {
    local_aws && !storage.is_remote()
}

/// internal method to transform the local aws url
fn transform_local_url(url: &str, public_url: Option<&str>) -> String {
    // NOTE: it is ok to use expect as this is only run locally
    let parsed = url::Url::parse(url).expect("valid url");
    let host = parsed.host_str().unwrap();
    let port = parsed.port().unwrap_or(4566);
    let path = parsed.path();
    let query = parsed.query().map(|q| format!("?{q}")).unwrap_or_default();

    let origin = public_url
        .map(|url| url.trim_end_matches('/').to_owned())
        .unwrap_or_else(|| format!("http://localhost:{port}"));

    // Path-style LocalStack URLs generated inside Docker use `localstack` as
    // the host, which the browser on the host machine cannot resolve. Keep the
    // existing path (`/{bucket}/{key}`) and use the browser-facing origin.
    if host == "localstack" || host == "localhost" {
        return format!("{origin}{path}{query}");
    }

    // hostname should be in the form {asset}.localstack or {asset}.localhost;
    // any other endpoint (a test's own, by address) is reachable as it is.
    let Some(asset) = host
        .strip_suffix(".localstack")
        .or_else(|| host.strip_suffix(".localhost"))
    else {
        return url.to_owned();
    };

    format!("{origin}/{asset}{path}{query}")
}

/// Transforms a localstack url into one that will work within the app
/// For example, presigned urls for localstack come out as `http://{BUCKET_NAME}.localstack:{PORT}`
/// but we need them to be formulated as `http://localhost:{PORT}/bucket-name`.
/// `LOCAL_AWS_PUBLIC_URL`, when set by the local stack, supplies the browser-facing
/// endpoint so named instances can use their HTTPS storage proxy.
pub fn transform_aws_url(url: &str) -> String {
    if is_local_aws() && !ObjectStorage::from_env().is_remote() {
        let public_url = LocalAwsPublicUrl::new();
        return transform_local_url(url, public_url.as_ref().map(|url| url.as_ref()));
    }
    url.to_string()
}

/// The query an in-stack fetch sends to LocalStack. A CloudFront-style link
/// loses its three signature parameters: the edge checks those, while LocalStack
/// reads `Signature` and `Expires` as an S3 signature and refuses the request.
/// An S3 link carries no `Key-Pair-Id` and is passed on as it is.
fn query_for_storage(query: Option<&str>) -> String {
    const CDN_PARAMETERS: [&str; 3] = ["Expires", "Signature", "Key-Pair-Id"];
    fn name(pair: &str) -> &str {
        pair.split('=').next().unwrap_or(pair)
    }
    let Some(query) = query else {
        return String::new();
    };
    if !query.split('&').any(|pair| name(pair) == "Key-Pair-Id") {
        return format!("?{query}");
    }
    let kept: Vec<&str> = query
        .split('&')
        .filter(|pair| !CDN_PARAMETERS.contains(&name(pair)))
        .collect();
    if kept.is_empty() {
        String::new()
    } else {
        format!("?{}", kept.join("&"))
    }
}

/// internal method to transform a browser-facing local url into one reachable
/// from inside the docker network
fn transform_internal_url(url: &str, local_aws_url: &str, public_url: Option<&str>) -> String {
    // NOTE: it is ok to use expect as this is only run locally
    let parsed = url::Url::parse(url).expect("valid url");
    let host = parsed.host_str().unwrap();
    let path = parsed.path();
    let query = query_for_storage(parsed.query());

    // The HTTPS app proxy exposes storage below a path prefix. Match only
    // that configured endpoint and remove its prefix before calling S3.
    if let Some(public) = public_url.and_then(|url| url::Url::parse(url).ok())
        && parsed.origin() == public.origin()
        && let Some(key) = path.strip_prefix(&format!("{}/", public.path().trim_end_matches('/')))
    {
        return format!("{}/{key}{query}", local_aws_url.trim_end_matches('/'));
    }

    // Browser-facing local URLs use `localhost`, which inside a container
    // resolves to the container itself. Use the SDK endpoint, including its
    // internal port, so service-to-service fetches reach LocalStack. Leave any other
    // host untouched.
    if host == "localhost" || host == "localstack" {
        return format!("{}{path}{query}", local_aws_url.trim_end_matches('/'));
    }

    url.to_string()
}

/// Transforms a browser-facing local URL into one reachable from inside the
/// app's own containers when fetching an object server-side.
///
/// The inverse of [`transform_aws_url`]: remove the configured public endpoint's
/// origin and proxy prefix so container clients reach LocalStack directly.
/// Legacy localhost URLs are also supported. No-op outside local AWS.
pub fn transform_aws_url_for_internal_fetch(url: &str) -> String {
    if ObjectStorage::from_env().is_remote() {
        return url.to_string();
    }
    if let Some(local_aws_url) = LocalAwsUrl::new() {
        let public_url = LocalAwsPublicUrl::new();
        return transform_internal_url(
            url,
            local_aws_url.as_ref(),
            public_url.as_ref().map(|url| url.as_ref()),
        );
    }
    url.to_string()
}

#[cfg(test)]
mod test;
