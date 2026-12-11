//! Exercise the SDK's selected default connector, not an injected HTTP client.
//! Only loopback servers and the SDK's test credentials are used.

use super::*;
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{method, path},
};

#[cfg(feature = "s3")]
#[tokio::test]
async fn s3_default_transport_works_without_the_legacy_rustls_feature() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/"))
        .respond_with(ResponseTemplate::new(200).set_body_raw(
            "<ListAllMyBucketsResult><Buckets><Bucket><Name>fixture-bucket</Name></Bucket></Buckets></ListAllMyBucketsResult>",
            "application/xml",
        ))
        .expect(1)
        .mount(&server)
        .await;
    let config = local_aws_config(&server.uri()).await;
    let client = aws_sdk_s3::Client::from_conf(
        aws_sdk_s3::config::Builder::from(&config)
            .force_path_style(true)
            .build(),
    );
    let result = client.list_buckets().send().await.unwrap();
    assert_eq!(result.buckets().len(), 1);
    assert_eq!(result.buckets()[0].name(), Some("fixture-bucket"));
}

#[cfg(feature = "sqs")]
#[tokio::test]
async fn sqs_default_transport_works_without_the_legacy_rustls_feature() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/"))
        .and(wiremock::matchers::header(
            "x-amz-target",
            "AmazonSQS.ListQueues",
        ))
        .respond_with(ResponseTemplate::new(200).set_body_raw(
            r#"{"QueueUrls":["http://localhost/fixture-queue"]}"#,
            "application/x-amz-json-1.0",
        ))
        .expect(1)
        .mount(&server)
        .await;
    let config = local_aws_config(&server.uri()).await;
    let client = aws_sdk_sqs::Client::new(&config);
    let result = client.list_queues().send().await.unwrap();
    assert_eq!(result.queue_urls(), ["http://localhost/fixture-queue"]);
}

/// The R2 / S3-compatible branch of the switch: requests go to the configured
/// endpoint, path style, signed with the configured key (not LocalStack's `test`).
#[cfg(feature = "s3")]
#[tokio::test]
async fn object_storage_endpoint_sends_path_style_requests_signed_with_its_key() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/doc-storage/some/key"))
        .and(wiremock::matchers::header_regex(
            "authorization",
            "Credential=object-key-id/[0-9]{8}/auto/s3/aws4_request",
        ))
        .respond_with(ResponseTemplate::new(200).set_body_raw("hello", "text/plain"))
        .expect(1)
        .mount(&server)
        .await;
    let storage = ObjectStorage::parse(Some(&server.uri()), None).unwrap();
    let client = s3_client_for(
        storage,
        Some(("object-key-id".into(), "object-secret".into())),
    )
    .await;
    let object = client
        .get_object()
        .bucket("doc-storage")
        .key("some/key")
        .send()
        .await
        .unwrap();
    let body = object.body.collect().await.unwrap().into_bytes();
    assert_eq!(&body[..], b"hello");
}

/// Presigned links from the endpoint point at the endpoint itself, so the
/// browser talks to R2 / S3 directly and no URL rewriting is needed.
#[cfg(feature = "s3")]
#[tokio::test]
async fn object_storage_endpoint_presigns_links_on_the_endpoint() {
    let storage =
        ObjectStorage::parse(Some("https://acct.r2.cloudflarestorage.com"), None).unwrap();
    let client = s3_client_for(storage, Some(("k".into(), "s".into()))).await;
    let link = client
        .put_object()
        .bucket("static-file-storage")
        .key("file/1")
        .presigned(
            aws_sdk_s3::presigning::PresigningConfig::expires_in(std::time::Duration::from_secs(
                60,
            ))
            .unwrap(),
        )
        .await
        .unwrap();
    assert!(
        link.uri()
            .starts_with("https://acct.r2.cloudflarestorage.com/static-file-storage/file/1?"),
        "{}",
        link.uri()
    );
}

/// aws storage mode signs with the instance role from IMDS even though the
/// stack's env carries LocalStack's dummy keys (`AWS_ACCESS_KEY_ID=test`).
#[cfg(feature = "s3")]
#[tokio::test]
async fn aws_mode_takes_credentials_from_imds_not_the_env() {
    use aws_sdk_s3::config::ProvideCredentials;
    let imds = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/latest/api/token"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("x-aws-ec2-metadata-token-ttl-seconds", "21600")
                .set_body_string("mock-token"),
        )
        .mount(&imds)
        .await;
    Mock::given(method("GET"))
        .and(path("/latest/meta-data/iam/security-credentials/"))
        .respond_with(ResponseTemplate::new(200).set_body_string("quewd-v2-server"))
        .mount(&imds)
        .await;
    Mock::given(method("GET"))
        .and(path("/latest/meta-data/iam/security-credentials/quewd-v2-server"))
        .respond_with(ResponseTemplate::new(200).set_body_string(
            r#"{"Code":"Success","Type":"AWS-HMAC","AccessKeyId":"ASIAFROMIMDS","SecretAccessKey":"imds-secret","Token":"imds-session","Expiration":"2099-01-01T00:00:00Z"}"#,
        ))
        .mount(&imds)
        .await;
    let client = aws_config::imds::Client::builder()
        .endpoint(imds.uri())
        .unwrap()
        .build();
    let config = real_aws_config_with("us-east-2".into(), client).await;
    let credentials = config
        .credentials_provider()
        .expect("a credentials provider")
        .provide_credentials()
        .await
        .unwrap();
    assert_eq!(credentials.access_key_id(), "ASIAFROMIMDS");
    assert_eq!(config.region().map(|r| r.as_ref()), Some("us-east-2"));
}
