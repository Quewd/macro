use super::*;
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{header, method, path},
};

const BUCKET: &str = "doc-storage";

/// Runs the calling test again in a process of its own whose files live in
/// LocalStack, as on a self-hosted stack: the setting is read from the
/// environment, which tests in one process share. False in that process,
/// where the caller goes on with its checks.
fn reran_with_files_in_localstack(test: &str) -> bool {
    if std::env::var_os("LOCAL_AWS_URL").is_some() {
        return false;
    }
    let output = std::process::Command::new(std::env::current_exe().unwrap())
        .args([
            "--exact",
            &format!("outbound::s3_upload_url::test::{test}"),
            "--nocapture",
        ])
        .env("LOCAL_AWS_URL", "http://localhost:4566")
        .env_remove("OBJECT_STORAGE_ENDPOINT")
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&output.stdout);
    assert!(
        output.status.success() && said.contains("1 passed"),
        "{said}{}",
        String::from_utf8_lossy(&output.stderr)
    );
    true
}

async fn adapter(server: &MockServer) -> S3UploadUrlAdapter {
    let config = aws_sdk_s3::Config::builder()
        .behavior_version_latest()
        .region(aws_sdk_s3::config::Region::new("us-east-1"))
        .credentials_provider(aws_sdk_s3::config::Credentials::new(
            "test", "test", None, None, "test",
        ))
        .endpoint_url(server.uri())
        .force_path_style(true)
        .build();
    S3UploadUrlAdapter::new(aws_sdk_s3::Client::from_conf(config), BUCKET, "docx-upload")
}

#[tokio::test]
async fn a_copy_is_stored_when_files_live_in_localstack() {
    if reran_with_files_in_localstack("a_copy_is_stored_when_files_live_in_localstack") {
        return;
    }
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/doc-storage/owner/copy/1"))
        .and(header("x-amz-copy-source", "doc-storage/owner/original/1"))
        .respond_with(ResponseTemplate::new(200).set_body_raw(
            "<CopyObjectResult><ETag>\"a\"</ETag></CopyObjectResult>",
            "application/xml",
        ))
        .expect(1)
        .mount(&server)
        .await;

    adapter(&server)
        .await
        .copy_object("owner/original/1", "owner/copy/1")
        .await
        .unwrap();
}

#[tokio::test]
async fn a_copy_that_storage_refuses_is_an_error_when_files_live_in_localstack() {
    if reran_with_files_in_localstack(
        "a_copy_that_storage_refuses_is_an_error_when_files_live_in_localstack",
    ) {
        return;
    }
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .respond_with(ResponseTemplate::new(403).set_body_raw(
            "<Error><Code>AccessDenied</Code></Error>",
            "application/xml",
        ))
        .mount(&server)
        .await;

    let copied = adapter(&server)
        .await
        .copy_object("owner/original/1", "owner/copy/1")
        .await;

    assert!(copied.is_err());
}

#[tokio::test]
async fn a_delete_removes_only_the_object_named_when_files_live_in_localstack() {
    if reran_with_files_in_localstack(
        "a_delete_removes_only_the_object_named_when_files_live_in_localstack",
    ) {
        return;
    }
    let server = MockServer::start().await;
    Mock::given(method("DELETE"))
        .and(path("/doc-storage/owner/copy/1"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;

    adapter(&server)
        .await
        .delete_object("owner/copy/1")
        .await
        .unwrap();

    assert_eq!(server.received_requests().await.unwrap().len(), 1);
}

#[tokio::test]
async fn a_snapshot_is_stored_when_files_live_in_localstack() {
    if reran_with_files_in_localstack("a_snapshot_is_stored_when_files_live_in_localstack") {
        return;
    }
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path(format!(
            "/doc-storage/{SYNC_SERVICE_SNAPSHOT_PREFIX}/a-document"
        )))
        .respond_with(ResponseTemplate::new(200))
        .expect(1)
        .mount(&server)
        .await;

    adapter(&server)
        .await
        .upload_snapshot("a-document", b"snapshot".to_vec())
        .await
        .unwrap();
}
