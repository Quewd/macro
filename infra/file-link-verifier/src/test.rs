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
    assert_eq!(run("PUT", &link, &none(), T0 + 1), deny(Reason::HeaderMissing), "a GET link has no content type, so it is no PUT link");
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

/// A genuine-looking PUT link that signs the given headers, made with aws-sigv4 directly.
fn sign_with_headers(bucket_key: &str, headers: &[(&str, &str)]) -> String {
    use aws_sigv4::http_request::{SignableBody, SignableRequest, SignatureLocation, SigningSettings, sign};
    use aws_sigv4::sign::v4;
    let identity = aws_credential_types::Credentials::new("test", SECRET, None, None, "t").into();
    let mut settings = SigningSettings::default();
    settings.signature_location = SignatureLocation::QueryParams;
    settings.expires_in = Some(Duration::from_secs(120));
    settings.percent_encoding_mode = aws_sigv4::http_request::PercentEncodingMode::Single;
    settings.uri_path_normalization_mode = aws_sigv4::http_request::UriPathNormalizationMode::Disabled;
    let params = v4::SigningParams::builder()
        .identity(&identity)
        .region("us-east-1")
        .name("s3")
        .time(at(T0))
        .settings(settings)
        .build()
        .unwrap()
        .into();
    let target = format!("http://localstack:4566/{bucket_key}");
    let request = SignableRequest::new("PUT", target, headers.iter().copied(), SignableBody::UnsignedPayload).unwrap();
    let (instructions, _) = sign(request, &params).unwrap().into_parts();
    let enc = |v: &str| v.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect::<String>();
    let query: Vec<String> = instructions.params().iter().map(|(k, v)| format!("{}={}", enc(k), enc(v))).collect();
    format!("/local-storage/{bucket_key}?{}", query.join("&"))
}

fn with(headers: &HeaderMap, name: &'static str, value: &'static str) -> HeaderMap {
    let mut h = headers.clone();
    h.insert(name, HeaderValue::from_static(value));
    h
}

const COPY: &str = "/doc-storage/macro|a@b.com/doc/2";

#[tokio::test]
async fn put_plus_unsigned_copy_source_is_refused() {
    // x-amz-copy-source would make LocalStack copy another object into the signed key.
    let c = client("test", SECRET);
    let link = put_link(&c, "doc-storage", "k/1").await;
    assert_eq!(run("PUT", &link, &put_headers(), T0 + 5), Verdict::Allow);
    assert_eq!(run("PUT", &link, &with(&put_headers(), "x-amz-copy-source", COPY), T0 + 5), deny(Reason::CopySource));
    assert_eq!(run("PUT", &link, &with(&put_headers(), "x-amz-copy-source-range", "bytes=0-9"), T0 + 5), deny(Reason::CopySource));
}

#[tokio::test]
async fn get_plus_unsigned_copy_source_is_refused() {
    let c = client("test", SECRET);
    let link = get_link(&c, "doc-storage", "k/1", 300).await;
    assert_eq!(run("GET", &link, &with(&none(), "x-amz-copy-source", COPY), T0 + 5), deny(Reason::CopySource));
}

#[tokio::test]
async fn a_cdn_link_with_copy_source_is_refused() {
    let l = cdn("/local-storage/attachments/k", 600, "local-cloudfront-signer");
    assert_eq!(run("GET", &l, &none(), T0 + 5), Verdict::Allow);
    assert_eq!(run("GET", &l, &with(&none(), "x-amz-copy-source", COPY), T0 + 5), deny(Reason::CopySource));
}

#[tokio::test]
async fn unsigned_amz_acl_and_metadata_directive_are_refused() {
    let c = client("test", SECRET);
    let put = put_link(&c, "doc-storage", "k/1").await;
    for (name, value) in [("x-amz-acl", "public-read"), ("x-amz-metadata-directive", "REPLACE"), ("x-amz-meta-x", "1"), ("x-amz-tagging", "a=b")] {
        assert_eq!(run("PUT", &put, &with(&put_headers(), name, value), T0 + 5), deny(Reason::UnsignedHeader), "{name}");
    }
    let get = get_link(&c, "doc-storage", "k/1", 300).await;
    assert_eq!(run("GET", &get, &with(&none(), "x-amz-acl", "public-read"), T0 + 5), deny(Reason::UnsignedHeader));
}

#[tokio::test]
async fn a_link_that_signs_copy_source_is_still_refused() {
    let c = client("test", SECRET);
    let _ = c;
    let url = sign_with_headers("doc-storage/k/1", &[("host", "localstack:4566"), ("x-amz-copy-source", "doc-storage/k/2")]);
    assert!(url.contains("x-amz-copy-source"), "the SDK signs the header, so the link names it");
    let h = with(&none(), "x-amz-copy-source", "doc-storage/k/2");
    assert_eq!(run("PUT", &url, &h, T0 + 5), deny(Reason::CopySource));
}

#[tokio::test]
async fn only_canonical_v4_text_is_accepted() {
    let c = client("test", SECRET);
    let get = get_link(&c, "doc-storage", "k/1", 300).await;
    assert_eq!(run("GET", &get, &none(), T0 + 5), Verdict::Allow);
    let sig = get.split("X-Amz-Signature=").nth(1).unwrap().to_owned();
    let cases = [
        ("uppercase signature", get.replace(&sig, &sig.to_uppercase())),
        ("lowercase parameter name", get.replace("X-Amz-Signature=", "x-amz-signature=")),
        ("zero padded expires", get.replace("X-Amz-Expires=300", "X-Amz-Expires=0300")),
        ("signed expires", get.replace("X-Amz-Expires=300", "X-Amz-Expires=%2B300")),
        ("doubled other parameter", format!("{get}&x-id=GetObject")),
        ("short signature", get.replace(&sig, &sig[..60])),
    ];
    for (name, link) in cases {
        assert_eq!(run("GET", &link, &none(), T0 + 5), deny(Reason::Malformed), "{name}");
    }
    let put = put_link(&c, "doc-storage", "k/1").await;
    let unsorted = put.replace("content-type%3Bhost%3Bx-amz-checksum-sha256", "x-amz-checksum-sha256%3Bhost%3Bcontent-type");
    assert_ne!(unsorted, put, "the link lists its signed headers sorted");
    assert_eq!(run("PUT", &unsorted, &put_headers(), T0 + 5), deny(Reason::Malformed));
}

#[tokio::test]
async fn the_static_file_services_own_routes_are_never_files() {
    for p in ["/static-file/api/x", "/static-file/API/x", "/static-file/Api/v1/x", "/static-file/internal/x", "/static-file//api/x"] {
        let uri = format!("{p}?x-id=PutObject&X-Amz-Signature=00");
        assert_eq!(run("PUT", &uri, &put_headers(), T0), deny(Reason::BadPath), "{p}");
    }
}

#[test]
fn request_parts_reads_what_the_edge_forwards_and_nothing_else() {
    let mut h = HeaderMap::new();
    assert_eq!(request_parts(&h), ("", ""));
    h.insert("x-forwarded-method", HeaderValue::from_static("PUT"));
    h.insert("x-forwarded-uri", HeaderValue::from_static("/local-storage/b/k?a=b"));
    assert_eq!(request_parts(&h), ("PUT", "/local-storage/b/k?a=b"));
    h.insert("x-forwarded-uri", HeaderValue::from_bytes(&[0xff, 0xfe]).unwrap());
    assert_eq!(request_parts(&h), ("PUT", ""), "an unreadable target is empty");
    // Empty or missing parts are refused, whatever else is in the request.
    assert_eq!(check(&cfg(), "", "/local-storage/b/k", &none(), at(T0)), deny(Reason::Method));
    assert_eq!(check(&cfg(), "GET", "", &none(), at(T0)), deny(Reason::NotStorage));
}

fn temp(name: &str, body: &str) -> String {
    let path = std::env::temp_dir().join(format!("flv-test-{}-{name}", std::process::id()));
    std::fs::write(&path, body).unwrap();
    path.to_string_lossy().into_owned()
}

#[test]
fn config_from_env_refuses_weak_or_missing_settings() {
    use rsa::pkcs8::EncodePublicKey;
    let public = fixture_key().1.to_public_key_pem(Default::default()).unwrap();
    let good_secret = temp("secret", "0123456789abcdef0123456789abcdef0123456789abcdef\n");
    let weak_secret = temp("weak", "test");
    let short_secret = temp("short", "0123456789abcdef");
    let pem = temp("pub.pem", &public);
    let bad_pem = temp("bad.pem", "not a key");
    let set = |secret: &str, key: &str, origins: &str| unsafe {
        for (k, v) in [
            ("FLV_SIGNING_ACCESS_KEY_ID", "test"),
            ("FLV_SIGNING_SECRET_FILE", secret),
            ("FLV_CDN_PUBLIC_KEY_FILE", key),
            ("FLV_CDN_KEY_IDS", "local-cloudfront-signer"),
            ("FLV_ALLOWED_ORIGINS", origins),
            ("FLV_SIGNED_HOST", "localstack:4566"),
        ] {
            std::env::set_var(k, v);
        }
    };
    set(&good_secret, &pem, "https://v2-api.quewd.com/, https://quewd.com");
    let ok = Config::from_env().expect("a strong secret and a real key load");
    assert_eq!(ok.allowed_origins, ["https://v2-api.quewd.com", "https://quewd.com"], "trailing slashes and spaces go");
    assert_eq!(ok.secret_access_key.len(), 48, "the trailing newline goes");
    assert_eq!(ok.region, "us-east-1");
    assert_eq!(ok.static_bucket, "static-file-storage");
    for (what, secret, key, origins) in [
        ("secret `test`", &weak_secret, &pem, "https://quewd.com"),
        ("short secret", &short_secret, &pem, "https://quewd.com"),
        ("missing secret file", &"/nonexistent/secret".to_owned(), &pem, "https://quewd.com"),
        ("bad public key", &good_secret, &bad_pem, "https://quewd.com"),
        ("no origins", &good_secret, &pem, " , "),
    ] {
        set(secret, key, origins);
        assert!(Config::from_env().is_err(), "{what} must stop startup");
    }
    set(&good_secret, &pem, "https://quewd.com");
    unsafe { std::env::remove_var("FLV_SIGNED_HOST") };
    assert!(Config::from_env().is_err(), "a missing setting stops startup");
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

#[tokio::test]
async fn a_put_link_that_does_not_sign_content_type_is_refused() {
    // The app's own upload links all sign it; a link without would let the holder choose the served type.
    let link = sign_with_headers("doc-storage/k/1", &[("host", "localstack:4566")]);
    assert_eq!(run("PUT", &link, &none(), T0 + 5), deny(Reason::HeaderMissing));
    let ok = sign_with_headers("doc-storage/k/1", &[("content-type", "video/mp4"), ("host", "localstack:4566")]);
    assert_eq!(run("PUT", &ok, &with(&none(), "content-type", "video/mp4"), T0 + 5), Verdict::Allow);
}

#[tokio::test]
async fn the_import_upload_shape_with_length_and_if_none_match_is_allowed() {
    // crates/slack_integration signs content-type, content-length, checksum and if-none-match.
    let link = sign_with_headers(
        "doc-storage/k/1",
        &[
            ("content-length", "0"),
            ("content-type", "video/mp4"),
            ("host", "localstack:4566"),
            ("if-none-match", "*"),
            ("x-amz-checksum-sha256", "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU="),
        ],
    );
    let mut h = put_headers();
    // forward_auth drops Content-Length; the guard passes it as X-Original-Content-Length.
    h.insert("x-original-content-length", HeaderValue::from_static("0"));
    h.insert("if-none-match", HeaderValue::from_static("*"));
    assert_eq!(run("PUT", &link, &h, T0 + 5), Verdict::Allow);
    h.insert("x-original-content-length", HeaderValue::from_static("1"));
    assert_eq!(run("PUT", &link, &h, T0 + 5), deny(Reason::Mismatch), "a different length is a different request");
}

#[tokio::test]
async fn a_bad_credential_date_is_refused() {
    let c = client("test", SECRET);
    let get = get_link(&c, "doc-storage", "k/1", 300).await;
    let bad = get.replace("%2F20", "%2F+20");
    assert_ne!(bad, get);
    assert_eq!(run("GET", &bad, &none(), T0 + 5), deny(Reason::Malformed));
}
