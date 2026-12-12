//! `GET /public-media/explore`: fresh signatures for the public Explore media.
//!
//! The web app bundles Explore's catalog and portfolio with unsigned media
//! addresses; the media CDN refuses an address without a token. This route
//! signs exactly the subjects in `data/explore-media-subjects.json` (the
//! addresses the bundle holds) and nothing else, so it can be public.

use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use hmac::digest::InvalidLength;
use hmac::{Hmac, Mac};
use serde::Serialize;
use sha2::Sha256;
use std::collections::BTreeMap;

use super::context::ApiContext;

type HmacSha256 = Hmac<Sha256>;

/// The media CDN's window for public immutable media: tokens expire on a
/// 30-day boundary, so every visitor in that window shares one address.
const BUCKET_SECONDS: u64 = 30 * 24 * 3600;
/// Who the token is for: anyone (a signed-out visitor).
const GUEST: &str = "guest";
/// Browsers and the edge may keep the answer this long; tokens live 30+ days.
const CACHE_CONTROL: &str = "public, max-age=10800";

static SUBJECTS_JSON: &str = include_str!("../../data/explore-media-subjects.json");

/// The media CDN signing key (`EXPLORE_MEDIA_CDN_SIGNING_KEY`).
#[derive(Clone)]
pub struct ExploreMediaSigner {
    key: Arc<[u8]>,
    subjects: Arc<[String]>,
}

impl std::fmt::Debug for ExploreMediaSigner {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ExploreMediaSigner")
            .field("subjects", &self.subjects.len())
            .finish_non_exhaustive()
    }
}

impl ExploreMediaSigner {
    pub fn new(key: &str) -> anyhow::Result<Self> {
        let subjects: Vec<String> = serde_json::from_str(SUBJECTS_JSON)?;
        Ok(Self::with_subjects(key, subjects))
    }

    fn with_subjects(key: &str, subjects: Vec<String>) -> Self {
        Self {
            key: Arc::from(key.as_bytes()),
            subjects: Arc::from(subjects),
        }
    }

    /// `<exp>.guest.<sig>`: HMAC-SHA256 over `v1\n<subject>\nguest\n<exp>`,
    /// base64url without padding (the media CDN's token).
    fn token(&self, subject: &str, expires: u64) -> Result<String, InvalidLength> {
        let mut mac = HmacSha256::new_from_slice(&self.key)?;
        mac.update(format!("v1\n{subject}\n{GUEST}\n{expires}").as_bytes());
        let sig = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
        Ok(format!("{expires}.{GUEST}.{sig}"))
    }

    fn sign_all(&self, now: u64) -> Result<ExploreMediaTokens, InvalidLength> {
        let expires = bucket_expiry(now);
        let tokens = self
            .subjects
            .iter()
            .map(|subject| Ok((subject.clone(), self.token(subject, expires)?)))
            .collect::<Result<_, InvalidLength>>()?;
        Ok(ExploreMediaTokens { expires, tokens })
    }
}

/// The second 30-day boundary from now: always 30 to 60 days ahead.
fn bucket_expiry(now: u64) -> u64 {
    (now / BUCKET_SECONDS + 2) * BUCKET_SECONDS
}

#[derive(Debug, Serialize)]
struct ExploreMediaTokens {
    /// When every token stops working (Unix seconds).
    expires: u64,
    /// Token per subject: a file key (`?t=`) or a folder scope (`/_t/`).
    tokens: BTreeMap<String, String>,
}

#[tracing::instrument(skip_all, fields(subjects))]
async fn explore_tokens(State(state): State<ApiContext>) -> Response {
    let Some(signer) = state.explore_media else {
        tracing::warn!("EXPLORE_MEDIA_CDN_SIGNING_KEY is not set");
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    tracing::Span::current().record("subjects", signer.subjects.len());
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or_default();
    match signer.sign_all(now) {
        Ok(tokens) => ([("cache-control", CACHE_CONTROL)], Json(tokens)).into_response(),
        Err(error) => {
            tracing::error!(error = ?error, "explore media signing failed");
            StatusCode::INTERNAL_SERVER_ERROR.into_response()
        }
    }
}

pub(super) fn router() -> Router<ApiContext> {
    Router::new().route("/public-media/explore", get(explore_tokens))
}

#[cfg(test)]
mod test;
