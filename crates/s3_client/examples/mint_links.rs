//! Mints file links with the repo's own signing code, for the file-link verifier's tests.
//! Env: LOCAL_AWS_URL, LOCAL_AWS_PUBLIC_URL, LOCAL_AWS_SIGNING_* (as the services have them),
//! MINT_BUCKET, MINT_KEY, MINT_STATIC_BUCKET, MINT_CDN_ORIGIN, MINT_CDN_KEY_ID, MINT_CDN_PRIVATE_KEY_FILE.
//! Prints one JSON object of named links to stdout; never prints keys or secrets.

use serde_json::json;
use std::time::{SystemTime, UNIX_EPOCH};

fn var(name: &str) -> String {
    std::env::var(name).unwrap_or_else(|_| panic!("{name} is required"))
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let bucket = var("MINT_BUCKET");
    let key = var("MINT_KEY");
    let static_bucket = var("MINT_STATIC_BUCKET");
    let s3 = s3_client::S3::new(quewd_aws_config::s3_client().await);
    let sha = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    let mime = "video/mp4";

    let get = s3.get_presigned_url(&bucket, &key, 300).await?;
    let get_short = s3.get_presigned_url(&bucket, &key, 2).await?;
    let put = s3.put_presigned_url(&bucket, &key, sha, mime).await?;
    let static_put = s3.put_presigned_url(&static_bucket, &key, sha, mime).await?;
    // The import-upload shape (crates/slack_integration): content type, length, checksum and If-None-Match all signed.
    let raw = quewd_aws_config::s3_client().await;
    let slack_put = raw
        .put_object()
        .bucket(&bucket)
        .key(format!("{key}.slack"))
        .content_type(mime)
        .content_length(0)
        .checksum_sha256(base64_of_hex(sha))
        .if_none_match("*")
        .presigned(aws_sdk_s3::presigning::PresigningConfig::expires_in(std::time::Duration::from_secs(300))?)
        .await?;
    let public = |u: &str| quewd_aws_config::transform_aws_url(u);

    let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs();
    let private_key = std::fs::read_to_string(var("MINT_CDN_PRIVATE_KEY_FILE"))?;
    let cdn_url = |ttl: i64, path_key: &str| -> anyhow::Result<String> {
        let options = cloudfront_sign::SignedOptions {
            key_pair_id: var("MINT_CDN_KEY_ID"),
            date_less_than: (now as i64 + ttl) as u64,
            private_key: private_key.clone(),
            ..Default::default()
        };
        Ok(cloudfront_sign::get_signed_url(
            &format!("{}/{}", var("MINT_CDN_ORIGIN"), path_key),
            &options,
        )?)
    };

    println!(
        "{}",
        json!({
            "get": public(get.uri()),
            "get_short": public(get_short.uri()),
            "put": public(&put),
            "put_headers": {"content-type": mime, "x-amz-checksum-sha256": base64_of_hex(sha)},
            "static_put": public(&static_put),
            "slack_put": public(slack_put.uri()),
            "cdn_get": cdn_url(600, &urlencoding::encode(&key))?,
            "cdn_expired": cdn_url(-60, &urlencoding::encode(&key))?,
        })
    );
    Ok(())
}

fn base64_of_hex(hex_str: &str) -> String {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.encode(hex::decode(hex_str).expect("hex"))
}
