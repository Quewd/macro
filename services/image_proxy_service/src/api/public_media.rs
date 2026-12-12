//! `GET /public-media/explore`: presigned addresses for the public Explore media.
//!
//! The web app bundles Explore's catalog and portfolio with unsigned media
//! addresses. This route presigns (S3 SigV4, R2) a GET for exactly the file
//! keys in `data/explore-media-subjects.json` (the addresses the bundle holds)
//! and nothing else, so it can be public. HLS (folder scopes and playlists)
//! cannot be presigned as one address; the page plays the mp4 instead.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use aws_sdk_s3::config::{BehaviorVersion, Credentials, Region};
use aws_sdk_s3::presigning::PresigningConfig;
use axum::Json;
use axum::Router;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use serde::Serialize;

use super::context::ApiContext;

/// SigV4's longest presign: 7 days.
const EXPIRES_SECONDS: u64 = 7 * 24 * 3600;
/// Signing starts on a 3-hour boundary, so every visitor in that window gets
/// the same addresses (and the media cache hits) and each lives 7 days less
/// at most 3 hours.
const WINDOW_SECONDS: u64 = 3 * 3600;
/// Browsers and the edge may keep the answer for one window.
const CACHE_CONTROL: &str = "public, max-age=10800";
/// The bucket the old app's media lives in.
pub const DEFAULT_BUCKET: &str = "media";

static SUBJECTS_JSON: &str = include_str!("../../data/explore-media-subjects.json");

/// Where Explore's media lives: an S3-compatible endpoint (R2) and its keys.
pub struct ExploreMediaStore<'a> {
    pub endpoint: &'a str,
    pub access_key_id: &'a str,
    pub secret_access_key: &'a str,
    pub bucket: &'a str,
}

#[derive(Clone)]
pub struct ExploreMediaSigner {
    client: aws_sdk_s3::Client,
    bucket: Arc<str>,
    /// Single-object keys only (see [`presignable`]).
    keys: Arc<[String]>,
}

impl std::fmt::Debug for ExploreMediaSigner {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ExploreMediaSigner")
            .field("bucket", &self.bucket)
            .field("keys", &self.keys.len())
            .finish_non_exhaustive()
    }
}

impl ExploreMediaSigner {
    pub fn new(store: ExploreMediaStore<'_>) -> anyhow::Result<Self> {
        let subjects: Vec<String> = serde_json::from_str(SUBJECTS_JSON)?;
        Ok(Self::with_subjects(store, subjects))
    }

    fn with_subjects(store: ExploreMediaStore<'_>, subjects: Vec<String>) -> Self {
        let config = aws_sdk_s3::Config::builder()
            .behavior_version(BehaviorVersion::latest())
            .region(Region::new("auto"))
            .endpoint_url(store.endpoint)
            .credentials_provider(Credentials::new(
                store.access_key_id,
                store.secret_access_key,
                None,
                None,
                "explore-media",
            ))
            .force_path_style(true)
            .build();
        Self {
            client: aws_sdk_s3::Client::from_conf(config),
            bucket: Arc::from(store.bucket),
            keys: subjects
                .into_iter()
                .filter(|subject| presignable(subject))
                .collect(),
        }
    }

    async fn presign(&self, key: &str, start: SystemTime) -> anyhow::Result<String> {
        let config = PresigningConfig::builder()
            .start_time(start)
            .expires_in(Duration::from_secs(EXPIRES_SECONDS))
            .build()?;
        let request = self
            .client
            .get_object()
            .bucket(self.bucket.as_ref())
            .key(key)
            .presigned(config)
            .await?;
        Ok(request.uri().to_owned())
    }

    async fn sign_all(&self, now: u64) -> anyhow::Result<ExploreMediaUrls> {
        let start = window_start(now);
        let at = UNIX_EPOCH + Duration::from_secs(start);
        let mut urls = BTreeMap::new();
        for key in self.keys.iter() {
            urls.insert(key.clone(), self.presign(key, at).await?);
        }
        Ok(ExploreMediaUrls {
            expires: start + EXPIRES_SECONDS,
            urls,
        })
    }
}

/// A single object. Folder scopes (`.../`) and HLS playlists (whose segments
/// are separate objects) can't be opened through one presigned address.
fn presignable(subject: &str) -> bool {
    !subject.ends_with('/') && !subject.ends_with(".m3u8")
}

/// The 3-hour boundary at or before `now`.
fn window_start(now: u64) -> u64 {
    now / WINDOW_SECONDS * WINDOW_SECONDS
}

#[derive(Debug, Serialize)]
struct ExploreMediaUrls {
    /// When every address stops working (Unix seconds).
    expires: u64,
    /// Presigned GET address per bundled file key.
    urls: BTreeMap<String, String>,
}

#[tracing::instrument(skip_all, fields(keys))]
async fn explore_urls(State(state): State<ApiContext>) -> Response {
    let Some(signer) = state.explore_media else {
        tracing::warn!("Explore media storage (EXPLORE_MEDIA_S3_*) is not set");
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    tracing::Span::current().record("keys", signer.keys.len());
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or_default();
    match signer.sign_all(now).await {
        Ok(urls) => ([("cache-control", CACHE_CONTROL)], Json(urls)).into_response(),
        Err(error) => {
            tracing::error!(error = ?error, "explore media presigning failed");
            StatusCode::INTERNAL_SERVER_ERROR.into_response()
        }
    }
}

pub(super) fn router() -> Router<ApiContext> {
    Router::new().route("/public-media/explore", get(explore_urls))
}

#[cfg(test)]
pub(crate) fn test_signer() -> ExploreMediaSigner {
    ExploreMediaSigner::new(ExploreMediaStore {
        endpoint: "https://account.r2.cloudflarestorage.com",
        access_key_id: "test-access-key",
        secret_access_key: "test-secret",
        bucket: DEFAULT_BUCKET,
    })
    .expect("bundled subjects parse")
}

#[cfg(test)]
mod test;
