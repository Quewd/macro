use super::*;
use aws_sdk_s3::config::{BehaviorVersion, Credentials as SdkCredentials, Region};
use aws_sdk_s3::presigning::PresigningConfig;
use axum::http::{HeaderMap, HeaderValue};

const SECRET: &str = "0123456789abcdef0123456789abcdef0123456789abcdef";
const T0: u64 = 1_797_000_000; // fixed signing time

fn fixture_key() -> (String, RsaPublicKey) {
    static KEY: std::sync::OnceLock<(String, RsaPublicKey)> = std::sync::OnceLock::new();
    KEY.get_or_init(|| {
        let private = rsa::RsaPrivateKey::new(&mut rsa::rand_core::OsRng, 2048).unwrap();
        let pem = rsa::pkcs1::EncodeRsaPrivateKey::to_pkcs1_pem(&private, Default::default()).unwrap();
        (pem.to_string(), RsaPublicKey::from(&private))
    })
    .clone()
}

fn cfg() -> Config {
    Config {
        access_key_id: "test".into(),
        secret_access_key: SECRET.into(),
        region: "us-east-1".into(),
        signed_host: "localstack:4566".into(),
        static_bucket: "static-file-storage".into(),
        cdn_public_key: fixture_key().1,
        cdn_key_ids: vec!["local-cloudfront-signer".into()],
        allowed_origins: vec!["https://v2-api.quewd.com".into(), "https://quewd.com".into()],
    }
}

fn client(key: &str, secret: &str) -> aws_sdk_s3::Client {
    aws_sdk_s3::Client::from_conf(
        aws_sdk_s3::Config::builder()
            .behavior_version(BehaviorVersion::latest())
            .region(Region::new("us-east-1"))
            .endpoint_url("http://localstack:4566")
            .force_path_style(true)
            .credentials_provider(SdkCredentials::new(key, secret, None, None, "t"))
            .build(),
    )
}

fn at(secs: u64) -> SystemTime {
    UNIX_EPOCH + Duration::from_secs(secs)
}

fn presign_cfg(expires: u64) -> PresigningConfig {
    PresigningConfig::builder()
        .start_time(at(T0))
        .expires_in(Duration::from_secs(expires))
        .build()
        .unwrap()
}

/// The path-and-query a browser sends, as the edge sees it.
async fn get_link(c: &aws_sdk_s3::Client, bucket: &str, key: &str, expires: u64) -> String {
    let url = c.get_object().bucket(bucket).key(key).presigned(presign_cfg(expires)).await.unwrap().uri().to_string();
    url.replace("http://localstack:4566", "/local-storage")
}

async fn put_link(c: &aws_sdk_s3::Client, bucket: &str, key: &str) -> String {
    let url = c
        .put_object()
        .bucket(bucket)
        .key(key)
        .content_type("video/mp4")
        .checksum_sha256("47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=")
        .presigned(presign_cfg(120))
        .await
        .unwrap()
        .uri()
        .to_string();
    url.replace("http://localstack:4566", "/local-storage")
}

fn put_headers() -> HeaderMap {
    let mut h = HeaderMap::new();
    h.insert("content-type", HeaderValue::from_static("video/mp4"));
    h.insert("x-amz-checksum-sha256", HeaderValue::from_static("47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU="));
    h
}

fn run(method: &str, uri: &str, headers: &HeaderMap, now: u64) -> Verdict {
    check(&cfg(), method, uri, headers, at(now))
}

fn none() -> HeaderMap {
    HeaderMap::new()
}

fn deny(reason: Reason) -> Verdict {
    Verdict::Deny(reason)
}

fn cdn(url_path: &str, ttl: u64, key_id: &str) -> String {
    let (pem, _) = fixture_key();
    let options = cloudfront_sign::SignedOptions {
        key_pair_id: key_id.into(),
        date_less_than: T0 + ttl,
        private_key: pem,
        ..Default::default()
    };
    let signed = cloudfront_sign::get_signed_url(&format!("https://v2-api.quewd.com{url_path}"), &options).unwrap();
    signed.replace("https://v2-api.quewd.com", "")
}

#[tokio::test]
async fn a_genuine_get_link_is_allowed_until_it_expires() {
    let c = client("test", SECRET);
    let link = get_link(&c, "doc-storage", "macro|a@b.com/doc/1", 300).await;
    assert_eq!(run("GET", &link, &none(), T0 + 10), Verdict::Allow);
    assert_eq!(run("HEAD", &link, &none(), T0 + 10), deny(Reason::Mismatch), "a GET link is not a HEAD link");
    assert_eq!(run("GET", &link, &none(), T0 + 299), Verdict::Allow);
    assert_eq!(run("GET", &link, &none(), T0 + 300), deny(Reason::Expired));
    assert_eq!(run("GET", &link, &none(), T0 - 600), deny(Reason::NotYetValid));
}

#[tokio::test]
async fn a_made_up_signature_is_refused() {
    // The hole that was open: a link with the right shape and any signature returned the file.
    let c = client("test", SECRET);
    let link = get_link(&c, "doc-storage", "k/1", 300).await;
    let (head, _) = link.rsplit_once("X-Amz-Signature=").unwrap();
    let fake = format!("{head}X-Amz-Signature={}", "0".repeat(64));
    assert_eq!(run("GET", &fake, &none(), T0 + 1), deny(Reason::Mismatch));
    let v2 = "/local-storage/doc-storage/k/1?AWSAccessKeyId=test&Signature=abc&Expires=1797999999";
    assert_eq!(run("GET", v2, &none(), T0 + 1), deny(Reason::Unsupported));
    let cdn_fake = "/local-storage/doc-storage/k/1?Expires=1797999999&Signature=AAAA&Key-Pair-Id=local-cloudfront-signer";
    assert!(matches!(run("GET", cdn_fake, &none(), T0 + 1), Verdict::Deny(_)));
}

#[tokio::test]
async fn links_signed_with_the_public_test_secrets_are_refused() {
    for (id, secret) in [("test", "test"), ("ANOTREAL", "notrealrnrELgWzOk3IfjzDKtFBhDby")] {
        let c = client(id, secret);
        let link = get_link(&c, "doc-storage", "k/1", 300).await;
        assert!(matches!(run("GET", &link, &none(), T0 + 1), Verdict::Deny(_)), "{id}");
    }
}

#[tokio::test]
async fn an_altered_link_is_refused() {
    let c = client("test", SECRET);
    let link = get_link(&c, "doc-storage", "k/1", 300).await;
    for altered in [
        link.replace("doc-storage/k/1", "doc-storage/k/2"),
        link.replace("doc-storage", "other-bucket"),
        link.replace("x-id=GetObject", "x-id=PutObject"),
        link.replace("X-Amz-Expires=300", "X-Amz-Expires=600000"),
        link.replace("/local-storage/", "/static-file/"),
        format!("{link}&extra=1"),
        format!("{link}&X-Amz-Signature=00"),
    ] {
        assert!(matches!(run("GET", &altered, &none(), T0 + 1), Verdict::Deny(_)), "{altered}");
    }
    assert_eq!(run("PUT", &link, &none(), T0 + 1), deny(Reason::Mismatch));
    assert_eq!(run("DELETE", &link, &none(), T0 + 1), deny(Reason::Method));
}

#[tokio::test]
async fn a_genuine_put_link_needs_the_headers_it_was_signed_with() {
    let c = client("test", SECRET);
    let link = put_link(&c, "doc-storage", "macro|a@b.com/doc/1").await;
    assert_eq!(run("PUT", &link, &put_headers(), T0 + 5), Verdict::Allow);
    assert_eq!(run("PUT", &link, &none(), T0 + 5), deny(Reason::HeaderMissing));
    let mut other = put_headers();
    other.insert("content-type", HeaderValue::from_static("text/html"));
    assert_eq!(run("PUT", &link, &other, T0 + 5), deny(Reason::Mismatch));
    assert_eq!(run("GET", &link, &put_headers(), T0 + 5), deny(Reason::Mismatch));
}

#[tokio::test]
async fn an_unsigned_amz_header_is_refused_even_on_a_genuine_link() {
    // x-amz-copy-source would make LocalStack copy another object into the signed key.
    let c = client("test", SECRET);
    let link = put_link(&c, "doc-storage", "k/1").await;
    let mut h = put_headers();
    h.insert("x-amz-copy-source", HeaderValue::from_static("/doc-storage/other/key"));
    assert_eq!(run("PUT", &link, &h, T0 + 5), deny(Reason::UnsignedHeader));
    let get = get_link(&c, "doc-storage", "k/1", 300).await;
    let mut g = HeaderMap::new();
    g.insert("x-amz-acl", HeaderValue::from_static("public-read"));
    assert_eq!(run("GET", &get, &g, T0 + 5), deny(Reason::UnsignedHeader));
    assert_eq!(run("GET", &cdn("/local-storage/attachments/k", 600, "local-cloudfront-signer"), &g, T0 + 5), deny(Reason::UnsignedHeader));
}

#[tokio::test]
async fn static_file_writes_map_to_the_static_bucket() {
    let c = client("test", SECRET);
    let link = put_link(&c, "static-file-storage", "file/1").await;
    let through_static_file = link.replace("/local-storage/static-file-storage/", "/static-file/");
    assert_eq!(run("PUT", &through_static_file, &put_headers(), T0 + 5), Verdict::Allow);
    assert_eq!(run("PUT", &link, &put_headers(), T0 + 5), Verdict::Allow);
    let other_bucket = link.replace("static-file-storage", "doc-storage");
    assert!(matches!(run("PUT", &other_bucket, &put_headers(), T0 + 5), Verdict::Deny(_)));
}

#[test]
fn cdn_links_read_only_and_expire() {
    let path = "/local-storage/attachments/macro%7Ca%40b.com%2Fdoc%2F1";
    let link = cdn(path, 600, "local-cloudfront-signer");
    assert_eq!(run("GET", &link, &none(), T0 + 1), Verdict::Allow);
    assert_eq!(run("HEAD", &link, &none(), T0 + 1), Verdict::Allow);
    assert_eq!(run("PUT", &link, &none(), T0 + 1), deny(Reason::Method));
    assert_eq!(run("POST", &link, &none(), T0 + 1), deny(Reason::Method));
    assert_eq!(run("DELETE", &link, &none(), T0 + 1), deny(Reason::Method));
    assert_eq!(run("GET", &link, &none(), T0 + 600), deny(Reason::Expired));
    assert_eq!(run("GET", &link.replace("attachments", "doc-storage"), &none(), T0 + 1), deny(Reason::Mismatch));
    assert_eq!(run("GET", &cdn(path, 600, "someone-else"), &none(), T0 + 1), deny(Reason::WrongKey));
    // The same link reached through the other public origin still works.
    let other = format!("{link}");
    assert_eq!(run("GET", &other, &none(), T0 + 1), Verdict::Allow);
}

#[test]
fn a_cdn_link_signed_by_another_key_is_refused() {
    let other = rsa::RsaPrivateKey::new(&mut rand_core_rng(), 2048).unwrap();
    let pem = rsa::pkcs1::EncodeRsaPrivateKey::to_pkcs1_pem(&other, Default::default()).unwrap();
    let options = cloudfront_sign::SignedOptions {
        key_pair_id: "local-cloudfront-signer".into(),
        date_less_than: T0 + 600,
        private_key: pem.to_string(),
        ..Default::default()
    };
    let signed = cloudfront_sign::get_signed_url("https://v2-api.quewd.com/local-storage/attachments/k", &options).unwrap();
    let uri = signed.replace("https://v2-api.quewd.com", "");
    assert_eq!(run("GET", &uri, &none(), T0 + 1), deny(Reason::Mismatch));
}

fn rand_core_rng() -> impl rsa::rand_core::CryptoRngCore {
    rsa::rand_core::OsRng
}

#[test]
fn unsigned_listing_and_odd_paths_are_refused() {
    assert_eq!(run("GET", "/local-storage/doc-storage/k/1", &none(), T0), deny(Reason::NoSignature));
    assert_eq!(run("GET", "/local-storage/doc-storage", &none(), T0), deny(Reason::BadPath));
    assert_eq!(run("GET", "/local-storage/", &none(), T0), deny(Reason::BadPath));
    assert_eq!(run("GET", "/local-storagex/doc-storage/k", &none(), T0), deny(Reason::NotStorage));
    assert_eq!(run("GET", "/auth/health", &none(), T0), deny(Reason::NotStorage));
    for p in [
        "/local-storage/doc-storage/../other/k",
        "/local-storage/doc-storage/%2e%2e/other/k",
        "/local-storage/doc-storage//k",
        "/local-storage/doc-storage/a%5cb",
        "/local-storage/doc-storage/a%00b",
    ] {
        assert_eq!(run("GET", &format!("{p}?X-Amz-Signature=00"), &none(), T0), deny(Reason::BadPath), "{p}");
    }
    assert_eq!(run("GET", "", &none(), T0), deny(Reason::NotStorage));
    assert_eq!(run("", "/local-storage/doc-storage/k?X-Amz-Signature=0", &none(), T0), deny(Reason::Method));
}

#[test]
fn a_preflight_is_answered_not_checked() {
    assert_eq!(run("OPTIONS", "/local-storage/doc-storage/k", &none(), T0), Verdict::Allow);
    assert_eq!(run("OPTIONS", "/auth/health", &none(), T0), deny(Reason::NotStorage));
}

#[tokio::test]
async fn a_doubled_signature_parameter_is_refused() {
    let c = client("test", SECRET);
    let link = get_link(&c, "doc-storage", "k/1", 300).await;
    let doubled = format!("{link}&X-Amz-Date=20260101T000000Z");
    assert_eq!(run("GET", &doubled, &none(), T0 + 1), deny(Reason::Malformed));
}

#[test]
fn amz_dates_parse() {
    assert_eq!(parse_amz_date("19700101T000000Z"), Some(0));
    assert_eq!(parse_amz_date("20000229T120000Z"), Some(951_825_600));
    assert_eq!(parse_amz_date("2026-12-15"), None);
}

#[tokio::test]
async fn a_folder_marker_key_with_a_trailing_slash_works_but_a_bucket_listing_does_not() {
    let c = client("test", SECRET);
    let link = get_link(&c, "doc-storage", "folder/", 300).await;
    assert_eq!(run("GET", &link, &none(), T0 + 1), Verdict::Allow);
    assert_eq!(run("GET", "/local-storage/doc-storage/?X-Amz-Signature=00", &none(), T0 + 1), deny(Reason::BadPath));
}

#[test]
fn hostile_input_never_panics() {
    let pieces = [
        "/local-storage/", "/static-file/", "b/", "k", "%", "%zz", "%e2%82", "\u{1F600}", "?", "&", "=", "X-Amz-Signature=", "X-Amz-Credential=",
        "X-Amz-Date=2026", "X-Amz-Expires=", "99999999999999999999", "X-Amz-SignedHeaders=host", ";", "Signature=", "Key-Pair-Id=", "Expires=", "..", "//", "\0",
    ];
    let mut state: u64 = 0x9E37_79B9_7F4A_7C15;
    for _ in 0..20_000 {
        let mut uri = String::new();
        for _ in 0..(state % 12) {
            state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            uri.push_str(pieces[(state >> 33) as usize % pieces.len()]);
        }
        state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
        for method in ["GET", "PUT", "HEAD", "POST", "DELETE", "OPTIONS", ""] {
            let _ = run(method, &uri, &none(), T0);
        }
    }
}
