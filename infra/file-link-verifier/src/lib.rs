//! Decides whether a request for a stored file carries a genuine, unexpired link.
//!
//! Two link kinds are accepted, and nothing else (v2 `AWSAccessKeyId` links, `Policy`
//! links, header-signed requests and unsigned requests are all refused):
//! * S3 SigV4 query links, recomputed with `aws-sigv4` against the one signing secret.
//!   The services sign for LocalStack's inner address, so the signed host and path are
//!   the inner ones: the public `/local-storage` prefix is removed and `/static-file`
//!   becomes the static-file bucket, exactly as the inner proxy rewrites them.
//! * CDN links (`Expires`, `Signature`, `Key-Pair-Id`), RSA-SHA1 over the policy the
//!   `cloudfront_sign` crate writes, GET and HEAD only.

use aws_credential_types::Credentials;
use aws_sigv4::http_request::{
    PercentEncodingMode, SignableBody, SignableRequest, SignatureLocation, SigningSettings,
    UriPathNormalizationMode, sign,
};
use aws_sigv4::sign::v4;
use base64::Engine;
use rsa::pkcs8::DecodePublicKey;
use rsa::{Pkcs1v15Sign, RsaPublicKey};
use sha1::{Digest, Sha1};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use subtle::ConstantTimeEq;

const LOCAL_STORAGE: &str = "/local-storage";
const STATIC_FILE: &str = "/static-file";
const MAX_EXPIRES: u64 = 604_800;
const CLOCK_SKEW: u64 = 300;
const V4_NAMES: [&str; 6] = [
    "X-Amz-Algorithm",
    "X-Amz-Credential",
    "X-Amz-Date",
    "X-Amz-Expires",
    "X-Amz-SignedHeaders",
    "X-Amz-Signature",
];
const V4_PARAMS: [&str; 6] = [
    "x-amz-algorithm",
    "x-amz-credential",
    "x-amz-date",
    "x-amz-expires",
    "x-amz-signedheaders",
    "x-amz-signature",
];

/// Why a link was refused. Words only: nothing from the link is ever recorded.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reason {
    NotStorage,
    BadPath,
    Method,
    NoSignature,
    Unsupported,
    Malformed,
    WrongKey,
    NotYetValid,
    Expired,
    HeaderMissing,
    UnsignedHeader,
    CopySource,
    Mismatch,
}

impl Reason {
    /// Every reason, for counters.
    pub const ALL: [Reason; 13] = [
        Self::NotStorage,
        Self::BadPath,
        Self::Method,
        Self::NoSignature,
        Self::Unsupported,
        Self::Malformed,
        Self::WrongKey,
        Self::NotYetValid,
        Self::Expired,
        Self::HeaderMissing,
        Self::UnsignedHeader,
        Self::CopySource,
        Self::Mismatch,
    ];

    /// Position in [`Reason::ALL`].
    pub fn index(self) -> usize {
        Self::ALL.iter().position(|r| *r == self).unwrap_or(0)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::NotStorage => "not-storage",
            Self::BadPath => "bad-path",
            Self::Method => "method",
            Self::NoSignature => "no-signature",
            Self::Unsupported => "unsupported-link",
            Self::Malformed => "malformed",
            Self::WrongKey => "wrong-key",
            Self::NotYetValid => "not-yet-valid",
            Self::Expired => "expired",
            Self::HeaderMissing => "signed-header-missing",
            Self::UnsignedHeader => "unsigned-amz-header",
            Self::CopySource => "copy-source",
            Self::Mismatch => "signature-mismatch",
        }
    }
}

/// The outcome for one request.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    Allow,
    Deny(Reason),
}

/// Verifier settings.
pub struct Config {
    pub access_key_id: String,
    pub secret_access_key: String,
    pub region: String,
    /// Host (with port) the services sign for, e.g. `localstack:4566`.
    pub signed_host: String,
    /// Bucket `/static-file/*` maps to.
    pub static_bucket: String,
    pub cdn_public_key: RsaPublicKey,
    pub cdn_key_ids: Vec<String>,
    /// Origins CDN links may have been signed for, e.g. `https://v2-api.quewd.com`.
    pub allowed_origins: Vec<String>,
}

impl Config {
    /// Reads the settings. Secrets come from files (`*_FILE`), never from argv.
    pub fn from_env() -> Result<Self, String> {
        let var = |n: &str| std::env::var(n).map_err(|_| format!("{n} is required"));
        let file = |n: &str| -> Result<String, String> {
            let path = var(n)?;
            std::fs::read_to_string(&path)
                .map(|s| s.trim().to_owned())
                .map_err(|e| format!("{n}: cannot read file: {e}"))
        };
        let list = |n: &str| -> Result<Vec<String>, String> {
            Ok(var(n)?
                .split(',')
                .map(|s| s.trim().trim_end_matches('/').to_owned())
                .filter(|s| !s.is_empty())
                .collect())
        };
        let secret = file("FLV_SIGNING_SECRET_FILE")?;
        if secret.len() < 32 || secret == "test" {
            return Err("FLV_SIGNING_SECRET_FILE must hold a strong secret (32+ characters)".into());
        }
        let pem = std::fs::read_to_string(var("FLV_CDN_PUBLIC_KEY_FILE")?)
            .map_err(|e| format!("FLV_CDN_PUBLIC_KEY_FILE: {e}"))?;
        let cdn_public_key = RsaPublicKey::from_public_key_pem(&pem)
            .map_err(|e| format!("FLV_CDN_PUBLIC_KEY_FILE is not a public key PEM: {e}"))?;
        let allowed_origins = list("FLV_ALLOWED_ORIGINS")?;
        if allowed_origins.is_empty() {
            return Err("FLV_ALLOWED_ORIGINS is empty".into());
        }
        Ok(Self {
            access_key_id: var("FLV_SIGNING_ACCESS_KEY_ID")?,
            secret_access_key: secret,
            region: std::env::var("FLV_REGION").unwrap_or_else(|_| "us-east-1".into()),
            signed_host: var("FLV_SIGNED_HOST")?,
            static_bucket: std::env::var("FLV_STATIC_BUCKET")
                .unwrap_or_else(|_| "static-file-storage".into()),
            cdn_public_key,
            cdn_key_ids: list("FLV_CDN_KEY_IDS")?,
            allowed_origins,
        })
    }
}

/// The method and target the edge forwarded (`X-Forwarded-Method`, `X-Forwarded-Uri`). Missing or
/// unreadable values come back empty, which `check` refuses.
pub fn request_parts(headers: &axum::http::HeaderMap) -> (&str, &str) {
    let text = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
    (text("x-forwarded-method"), text("x-forwarded-uri"))
}

/// Checks one request. `uri` is the original request target as the edge saw it
/// (path and query, still percent-encoded); `headers` are the original request headers.
pub fn check(
    cfg: &Config,
    method: &str,
    uri: &str,
    headers: &axum::http::HeaderMap,
    now: SystemTime,
) -> Verdict {
    match verify(cfg, method, uri, headers, now) {
        Ok(()) => Verdict::Allow,
        Err(reason) => Verdict::Deny(reason),
    }
}

fn verify(
    cfg: &Config,
    method: &str,
    uri: &str,
    headers: &axum::http::HeaderMap,
    now: SystemTime,
) -> Result<(), Reason> {
    let (path, query) = uri.split_once('?').unwrap_or((uri, ""));
    let inner = inner_path(cfg, path)?;
    // A preflight asks about a request, it never touches a file.
    if method == "OPTIONS" {
        return Ok(());
    }
    // Nobody deletes by link.
    if method.is_empty() || method == "DELETE" {
        return Err(Reason::Method);
    }
    // LocalStack acts on any x-amz-* header, signed or not: x-amz-copy-source turns a PUT into a copy of another
    // object. A copy is never allowed, signed or not, and any other x-amz-* header must be one the link signed.
    let signed_amz = signed_amz_headers(query);
    for key in headers.keys() {
        let k = key.as_str().to_ascii_lowercase();
        if k.starts_with("x-amz-copy-source") {
            return Err(Reason::CopySource);
        }
        if k.starts_with("x-amz-") && !signed_amz.contains(&k) {
            return Err(Reason::UnsignedHeader);
        }
    }
    let pairs: Vec<(&str, &str)> = query
        .split('&')
        .filter(|p| !p.is_empty())
        .map(|p| p.split_once('=').unwrap_or((p, "")))
        .collect();
    // The same key twice could be read differently downstream; the SDK never writes one.
    for (i, (k, _)) in pairs.iter().enumerate() {
        if pairs[..i].iter().any(|(o, _)| o.eq_ignore_ascii_case(k)) {
            return Err(Reason::Malformed);
        }
    }
    let has = |name: &str| pairs.iter().any(|(k, _)| k.eq_ignore_ascii_case(name));
    let now_s = now.duration_since(UNIX_EPOCH).map_err(|_| Reason::Malformed)?.as_secs();

    if has("X-Amz-Signature") {
        verify_v4(cfg, method, &inner, &pairs, headers, now_s)
    } else if has("Signature") && has("Key-Pair-Id") && has("Expires") && !has("Policy") && !has("AWSAccessKeyId") {
        verify_cdn(cfg, method, path, &pairs, now_s)
    } else if has("AWSAccessKeyId") || has("Policy") {
        Err(Reason::Unsupported)
    } else {
        Err(Reason::NoSignature)
    }
}

/// The `x-amz-*` names the link's `X-Amz-SignedHeaders` lists (signed values are checked later).
fn signed_amz_headers(query: &str) -> Vec<String> {
    query
        .split('&')
        .filter_map(|p| p.split_once('='))
        .find(|(k, _)| k.eq_ignore_ascii_case("X-Amz-SignedHeaders"))
        .and_then(|(_, v)| decode(v))
        .map(|v| {
            v.split(';')
                .map(str::to_owned)
                .filter(|n| n.starts_with("x-amz-"))
                .collect()
        })
        .unwrap_or_default()
}

/// The path LocalStack sees, which is what the services signed.
fn inner_path(cfg: &Config, path: &str) -> Result<String, Reason> {
    let (prefix_len, bucket_prefix) = if let Some(rest) = path.strip_prefix(LOCAL_STORAGE) {
        if !rest.starts_with('/') {
            return Err(Reason::NotStorage);
        }
        (LOCAL_STORAGE.len(), "")
    } else if let Some(rest) = path.strip_prefix(STATIC_FILE) {
        if !rest.starts_with('/') {
            return Err(Reason::NotStorage);
        }
        (STATIC_FILE.len(), cfg.static_bucket.as_str())
    } else {
        return Err(Reason::NotStorage);
    };
    let rest = &path[prefix_len..];
    // The proxy and LocalStack would clean these; a signature must bind the object that is served.
    let mut segments: Vec<&str> = rest[1..].split('/').collect();
    // A folder-marker key ends in a slash; an empty segment anywhere else is `//`.
    if segments.len() > 2 && segments.last() == Some(&"") {
        segments.pop();
    }
    let decoded_dot = |s: &str| matches!(s.to_ascii_lowercase().as_str(), "." | ".." | "%2e" | "%2e%2e" | ".%2e" | "%2e.");
    if segments.iter().any(|s| s.is_empty() || decoded_dot(s))
        || path.contains('\\')
        || path.contains("%00")
        || path.contains("%5c")
        || path.contains("%5C")
    {
        return Err(Reason::BadPath);
    }
    // `/api/*` and `/internal/*` under /static-file are the service's own routes (the inner proxy matches them
    // without regard to case); they are never a file, so never a link.
    if !bucket_prefix.is_empty() {
        let first = segments.first().map(|s| s.to_ascii_lowercase()).unwrap_or_default();
        if first == "api" || first == "internal" {
            return Err(Reason::BadPath);
        }
    }
    // A bucket and an object: never a bucket listing.
    if bucket_prefix.is_empty() && segments.len() < 2 {
        return Err(Reason::BadPath);
    }
    Ok(if bucket_prefix.is_empty() {
        rest.to_owned()
    } else {
        format!("/{bucket_prefix}{rest}")
    })
}

/// Digits only, no sign, no leading zero, no spaces.
fn plain_decimal(s: &str) -> Option<u64> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) || (s.len() > 1 && s.starts_with('0')) {
        return None;
    }
    s.parse().ok()
}

fn decode(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' => {
                let hex = s.get(i + 1..i + 3)?;
                out.push(u8::from_str_radix(hex, 16).ok()?);
                i += 3;
            }
            b'+' => {
                out.push(b'+');
                i += 1;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8(out).ok()
}

fn value<'a>(pairs: &[(&'a str, &'a str)], name: &str) -> Option<&'a str> {
    pairs.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| *v)
}

fn verify_v4(
    cfg: &Config,
    method: &str,
    inner: &str,
    pairs: &[(&str, &str)],
    headers: &axum::http::HeaderMap,
    now_s: u64,
) -> Result<(), Reason> {
    // Canonical text only: exact parameter names, lowercase hex signature, plain decimal expiry.
    for (k, _) in pairs {
        if V4_NAMES.iter().any(|n| k.eq_ignore_ascii_case(n)) && !V4_NAMES.contains(k) {
            return Err(Reason::Malformed);
        }
    }
    let get = |n: &str| value(pairs, n).ok_or(Reason::Malformed);
    if get("X-Amz-Algorithm")? != "AWS4-HMAC-SHA256" || value(pairs, "X-Amz-Security-Token").is_some() {
        return Err(Reason::Unsupported);
    }
    // Each v4 parameter exactly once: a doubled one could be read differently downstream.
    for name in V4_PARAMS {
        if pairs.iter().filter(|(k, _)| k.eq_ignore_ascii_case(name)).count() > 1 {
            return Err(Reason::Malformed);
        }
    }
    let credential = decode(get("X-Amz-Credential")?).ok_or(Reason::Malformed)?;
    let parts: Vec<&str> = credential.split('/').collect();
    if parts.len() != 5
        || parts[3] != "s3"
        || parts[4] != "aws4_request"
        || parts[1].len() != 8
        || !parts[1].bytes().all(|b| b.is_ascii_digit())
    {
        return Err(Reason::Malformed);
    }
    if parts[0] != cfg.access_key_id || parts[2] != cfg.region {
        return Err(Reason::WrongKey);
    }
    let date = get("X-Amz-Date")?;
    let signed_at = parse_amz_date(date).ok_or(Reason::Malformed)?;
    if !date.starts_with(parts[1]) {
        return Err(Reason::Malformed);
    }
    let expires = plain_decimal(get("X-Amz-Expires")?).ok_or(Reason::Malformed)?;
    if expires == 0 || expires > MAX_EXPIRES {
        return Err(Reason::Malformed);
    }
    if signed_at > now_s + CLOCK_SKEW {
        return Err(Reason::NotYetValid);
    }
    if now_s >= signed_at + expires {
        return Err(Reason::Expired);
    }
    let signed_headers = decode(get("X-Amz-SignedHeaders")?).ok_or(Reason::Malformed)?;
    let names: Vec<&str> = signed_headers.split(';').collect();
    // The SDK writes them sorted and once each; anything else is not a link the app made.
    if names.windows(2).any(|w| w[0] >= w[1]) {
        return Err(Reason::Malformed);
    }
    if !names.contains(&"host") {
        return Err(Reason::Malformed);
    }
    // Every upload link the app makes signs its content type (checked at each presigning call site); one that does
    // not would let the holder pick the type a stored file is served with.
    if method == "PUT" && !names.contains(&"content-type") {
        return Err(Reason::HeaderMissing);
    }
    let mut owned: Vec<(String, String)> = Vec::new();
    for name in names.iter().filter(|n| **n != "host") {
        if name.is_empty() || *name != name.to_ascii_lowercase() {
            return Err(Reason::Malformed);
        }
        // forward_auth never passes Content-Length on (the check is a bodiless GET); the guard hands it over as
        // X-Original-Content-Length, set by the edge itself so a client cannot choose it.
        let source = if *name == "content-length" { "x-original-content-length" } else { *name };
        let all: Vec<&str> = headers
            .get_all(source)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .collect();
        if all.is_empty() {
            return Err(Reason::HeaderMissing);
        }
        owned.push(((*name).to_owned(), all.join(",")));
    }
    // Everything except the signature and the parameters aws-sigv4 writes itself.
    let rest_query: String = pairs
        .iter()
        .filter(|(k, _)| !V4_PARAMS.iter().any(|p| k.eq_ignore_ascii_case(p)))
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("&");
    let target = if rest_query.is_empty() {
        format!("http://{}{}", cfg.signed_host, inner)
    } else {
        format!("http://{}{}?{}", cfg.signed_host, inner, rest_query)
    };

    let identity = Credentials::new(
        cfg.access_key_id.clone(),
        cfg.secret_access_key.clone(),
        None,
        None,
        "file-link-verifier",
    )
    .into();
    let mut settings = SigningSettings::default();
    settings.signature_location = SignatureLocation::QueryParams;
    settings.expires_in = Some(Duration::from_secs(expires));
    settings.percent_encoding_mode = PercentEncodingMode::Single;
    settings.uri_path_normalization_mode = UriPathNormalizationMode::Disabled;
    let params = v4::SigningParams::builder()
        .identity(&identity)
        .region(&cfg.region)
        .name("s3")
        .time(UNIX_EPOCH + Duration::from_secs(signed_at))
        .settings(settings)
        .build()
        .map_err(|_| Reason::Malformed)?
        .into();
    let request = SignableRequest::new(
        method,
        target,
        owned.iter().map(|(k, v)| (k.as_str(), v.as_str())),
        SignableBody::UnsignedPayload,
    )
    .map_err(|_| Reason::Malformed)?;
    let (instructions, _) = sign(request, &params).map_err(|_| Reason::Malformed)?.into_parts();
    let expected = instructions
        .params()
        .iter()
        .find(|(k, _)| *k == "X-Amz-Signature")
        .map(|(_, v)| v.to_string())
        .ok_or(Reason::Malformed)?;
    let given = get("X-Amz-Signature")?;
    if given.len() != 64 || !given.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return Err(Reason::Malformed);
    }
    if expected.len() == given.len() && bool::from(expected.as_bytes().ct_eq(given.as_bytes())) {
        Ok(())
    } else {
        Err(Reason::Mismatch)
    }
}

fn verify_cdn(
    cfg: &Config,
    method: &str,
    path: &str,
    pairs: &[(&str, &str)],
    now_s: u64,
) -> Result<(), Reason> {
    // A CDN link only reads.
    if method != "GET" && method != "HEAD" {
        return Err(Reason::Method);
    }
    for name in ["Expires", "Signature", "Key-Pair-Id"] {
        if pairs.iter().filter(|(k, _)| k.eq_ignore_ascii_case(name)).count() != 1 {
            return Err(Reason::Malformed);
        }
    }
    let key_id = value(pairs, "Key-Pair-Id").ok_or(Reason::Malformed)?;
    if !cfg.cdn_key_ids.iter().any(|k| k == key_id) {
        return Err(Reason::WrongKey);
    }
    let expires = plain_decimal(value(pairs, "Expires").ok_or(Reason::Malformed)?).ok_or(Reason::Malformed)?;
    if now_s >= expires {
        return Err(Reason::Expired);
    }
    let normalized = value(pairs, "Signature").ok_or(Reason::Malformed)?;
    let b64: String = normalized
        .chars()
        .map(|c| match c {
            '-' => '+',
            '_' => '=',
            '~' => '/',
            c => c,
        })
        .collect();
    let signature = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|_| Reason::Malformed)?;
    let rest: Vec<String> = pairs
        .iter()
        .filter(|(k, _)| {
            !["expires", "signature", "key-pair-id"].iter().any(|p| k.eq_ignore_ascii_case(p))
        })
        .map(|(k, v)| format!("{k}={v}"))
        .collect();
    let tail = if rest.is_empty() { String::new() } else { format!("?{}", rest.join("&")) };
    for origin in &cfg.allowed_origins {
        // The exact text `cloudfront_sign` signs.
        let policy = format!(
            "{{\"Statement\":[{{\"Resource\":\"{origin}{path}{tail}\",\"Condition\":{{\"DateLessThan\":{{\"AWS:EpochTime\":{expires}}}}}}}]}}"
        );
        let digest = Sha1::digest(policy.as_bytes());
        if cfg
            .cdn_public_key
            .verify(Pkcs1v15Sign::new::<Sha1>(), &digest, &signature)
            .is_ok()
        {
            return Ok(());
        }
    }
    Err(Reason::Mismatch)
}

/// `20261215T203626Z` as unix seconds.
pub fn parse_amz_date(s: &str) -> Option<u64> {
    let b = s.as_bytes();
    if b.len() != 16 || b[8] != b'T' || b[15] != b'Z' {
        return None;
    }
    let num = |r: std::ops::Range<usize>| s.get(r)?.parse::<u64>().ok();
    let (y, m, d, hh, mm, ss) = (num(0..4)?, num(4..6)?, num(6..8)?, num(9..11)?, num(11..13)?, num(13..15)?);
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) || hh > 23 || mm > 59 || ss > 60 {
        return None;
    }
    // days from civil
    let (y, m) = if m <= 2 { (y as i64 - 1, m as i64 + 9) } else { (y as i64, m as i64 - 3) };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * m + 2) / 5 + d as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    u64::try_from(days * 86_400 + (hh * 3600 + mm * 60 + ss) as i64).ok()
}

#[cfg(test)]
mod test;
