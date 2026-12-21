//! Signs short-lived GET links for imported files straight from R2, using the
//! bucket and key stored on the person's link row. No call to quewd.com.

use aws_sdk_s3::config::{BehaviorVersion, Credentials, Region};
use aws_sdk_s3::presigning::PresigningConfig;
use quewd_env_var::maybe_env_var;
use std::time::Duration;

maybe_env_var! {
    /// S3-compatible endpoint (R2) of the imported files' bucket.
    pub struct ExploreMediaS3Endpoint;
}
maybe_env_var! {
    /// Access key for `EXPLORE_MEDIA_S3_ENDPOINT`.
    pub struct ExploreMediaS3AccessKeyId;
}
maybe_env_var! {
    /// Secret for `EXPLORE_MEDIA_S3_ENDPOINT`.
    pub struct ExploreMediaS3SecretAccessKey;
}
maybe_env_var! {
    /// Bucket V2 signs imported files in; default `media`.
    pub struct ExploreMediaS3Bucket;
}

/// A set, non-empty value.
fn set<T: AsRef<str>>(value: Option<T>) -> Option<String> {
    value
        .map(|v| v.as_ref().to_owned())
        .filter(|v| !v.is_empty())
}

/// How long a signed link works.
pub const LINK_LIFETIME: Duration = Duration::from_secs(60 * 60);

/// How long a shared page's playback link works; the page asks again before
/// it ends, so a copied address is soon dead.
pub const PREVIEW_LIFETIME: Duration = Duration::from_secs(15 * 60);

/// One R2 (S3-compatible) bucket V2 may sign links for.
#[derive(Clone, Debug)]
pub struct MediaSigner {
    client: aws_sdk_s3::Client,
    bucket: String,
}

impl MediaSigner {
    pub fn new(endpoint: &str, access_key_id: &str, secret_access_key: &str, bucket: &str) -> Self {
        let config = aws_sdk_s3::Config::builder()
            .behavior_version(BehaviorVersion::latest())
            .region(Region::new("auto"))
            .endpoint_url(endpoint)
            .credentials_provider(Credentials::new(
                access_key_id,
                secret_access_key,
                None,
                None,
                "quewd-r2",
            ))
            .force_path_style(true)
            .build();
        Self {
            client: aws_sdk_s3::Client::from_conf(config),
            bucket: bucket.to_owned(),
        }
    }

    /// The same read-only R2 settings the image proxy uses for Explore media:
    /// `EXPLORE_MEDIA_S3_ENDPOINT`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY` and
    /// `_BUCKET` (default `media`). `None` when any required one is unset.
    pub fn from_env() -> Option<Self> {
        Some(Self::new(
            &set(ExploreMediaS3Endpoint::new())?,
            &set(ExploreMediaS3AccessKeyId::new())?,
            &set(ExploreMediaS3SecretAccessKey::new())?,
            &set(ExploreMediaS3Bucket::new()).unwrap_or_else(|| "media".to_owned()),
        ))
    }

    /// A signed GET for `key` in `bucket`; `None` for any other bucket.
    pub async fn sign(&self, bucket: &str, key: &str) -> Option<String> {
        self.sign_for(bucket, key, LINK_LIFETIME).await
    }

    /// A signed GET that works for `lifetime`; `None` for any other bucket.
    pub async fn sign_for(&self, bucket: &str, key: &str, lifetime: Duration) -> Option<String> {
        if bucket != self.bucket || key.is_empty() {
            return None;
        }
        let config = PresigningConfig::expires_in(lifetime).ok()?;
        let signed = self
            .client
            .get_object()
            .bucket(bucket)
            .key(key)
            .presigned(config)
            .await
            .ok()?;
        Some(signed.uri().to_owned())
    }

    /// The stored bytes of `key` in `bucket`, as a stream; `None` for any other
    /// bucket or when the object cannot be read.
    pub async fn object(
        &self,
        bucket: &str,
        key: &str,
    ) -> Option<aws_sdk_s3::primitives::ByteStream> {
        if bucket != self.bucket || key.is_empty() {
            return None;
        }
        let got = self
            .client
            .get_object()
            .bucket(bucket)
            .key(key)
            .send()
            .await
            .ok()?;
        Some(got.body)
    }

    /// A signed GET that the browser saves as a file named `name` instead of
    /// playing it; `None` for any other bucket.
    pub async fn sign_download(&self, metadata: &serde_json::Value, name: &str) -> Option<String> {
        let bucket = metadata["bucket"].as_str()?;
        let key = metadata["key"].as_str()?;
        if bucket != self.bucket || key.is_empty() {
            return None;
        }
        let config = PresigningConfig::expires_in(LINK_LIFETIME).ok()?;
        let signed = self
            .client
            .get_object()
            .bucket(bucket)
            .key(key)
            .response_content_disposition(attachment(name))
            .presigned(config)
            .await
            .ok()?;
        Some(signed.uri().to_owned())
    }

    /// Signs the file a link row's metadata points at.
    pub async fn sign_row(&self, metadata: &serde_json::Value) -> Option<String> {
        self.sign(metadata["bucket"].as_str()?, metadata["key"].as_str()?)
            .await
    }

    /// Signs a shared page's playback link for [`PREVIEW_LIFETIME`].
    pub async fn sign_preview(&self, metadata: &serde_json::Value) -> Option<String> {
        self.sign_for(
            metadata["bucket"].as_str()?,
            metadata["key"].as_str()?,
            PREVIEW_LIFETIME,
        )
        .await
    }
}

/// `Content-Disposition` for a download: a plain ASCII name that cannot break
/// out of the quotes, plus the real name for browsers that read `filename*`.
pub fn attachment(name: &str) -> String {
    let plain: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ' | '(' | ')') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let plain = plain.trim();
    let plain = if plain.is_empty() { "video" } else { plain };
    let encoded: String = name
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_') {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect();
    format!("attachment; filename=\"{plain}\"; filename*=UTF-8''{encoded}")
}

#[cfg(test)]
mod test;
