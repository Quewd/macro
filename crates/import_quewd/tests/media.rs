//! End to end on a real S3 store (SeaweedFS, SigV4 enforced): a person who owns a link row gets a
//! URL from /quewd/file-url, and that URL serves the exact stored bytes.
//! `QUEWD_TEST_DATABASE_URL=... QUEWD_TEST_S3_ENDPOINT=http://127.0.0.1:9000 \
//!  cargo test -p import_quewd --features "axum mcp-test" --test media`
#![cfg(all(feature = "axum", feature = "mcp-test"))]
use aws_sdk_s3::config::{BehaviorVersion, Credentials, Region};
use axum::body::{Body, to_bytes};
use axum::http::{Request, StatusCode};
use connectors::fake::FakeConnectors;
use import_quewd::ids::{foreign_id, link_id};
use import_quewd::inbound::{QuewdRouterState, quewd_router};
use import_quewd::media::MediaSigner;
use model_user::UserContext;
use quewd_authorization::{
    InternalIdentityClaims, MacroAuthorizationError, MacroAuthorizationService,
    MacroAuthorizationState, ValidatedCredential,
};
use rootcause::Report;
use std::sync::Arc;
use tower::ServiceExt as _;

#[derive(Clone)]
struct NameIsToken;
impl MacroAuthorizationService for NameIsToken {
    async fn authorize_identity(
        &self,
        jwt: &str,
    ) -> Result<ValidatedCredential, Report<MacroAuthorizationError>> {
        self.authorize(jwt).await.map(ValidatedCredential::session)
    }
    async fn authorize(&self, jwt: &str) -> Result<UserContext, Report<MacroAuthorizationError>> {
        Ok(UserContext {
            user_id: format!("macro|{jwt}@example.com"),
            fusion_user_id: Default::default(),
            permissions: None,
            organization_id: None,
        })
    }
    async fn authorize_internal(
        &self,
        _: &str,
        _: InternalIdentityClaims,
    ) -> Result<Option<UserContext>, Report<MacroAuthorizationError>> {
        Err(Report::new(MacroAuthorizationError::InvalidCredentials))
    }
}

#[tokio::test]
async fn owner_gets_a_url_that_serves_the_stored_bytes() {
    #[expect(
        clippy::disallowed_methods,
        reason = "the test runner sets the storage endpoint"
    )]
    let endpoint = std::env::var("QUEWD_TEST_S3_ENDPOINT").expect("set QUEWD_TEST_S3_ENDPOINT");
    let (key_id, secret, bucket) = ("minioadmin", "minioadmin", "media-fixture");
    let s3 = aws_sdk_s3::Client::from_conf(
        aws_sdk_s3::Config::builder()
            .behavior_version(BehaviorVersion::latest())
            .region(Region::new("auto"))
            .endpoint_url(&endpoint)
            .credentials_provider(Credentials::new(key_id, secret, None, None, "test"))
            .force_path_style(true)
            .build(),
    );
    let _ = s3.create_bucket().bucket(bucket).send().await;
    let bytes: Vec<u8> = (0..300_000u32).map(|i| (i * 7 % 251) as u8).collect();
    let key = "org_fixture/clips/fixture clip.mp4";
    s3.put_object()
        .bucket(bucket)
        .key(key)
        .body(bytes.clone().into())
        .send()
        .await
        .unwrap();

    #[expect(
        clippy::disallowed_methods,
        reason = "the test runner sets the database URL"
    )]
    let url = std::env::var("QUEWD_TEST_DATABASE_URL").unwrap();
    let db = sqlx::PgPool::connect(&url).await.unwrap();
    let (owner, stranger) = ("macro|fixture-owner@example.com", "fixture-stranger");
    sqlx::query!(
        "DELETE FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id=$1",
        owner
    )
    .execute(&db)
    .await
    .unwrap();
    let meta =
        serde_json::json!({"name": "fixture clip.mp4", "bucket": bucket, "key": key}).to_string();
    sqlx::query!(
        "INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) VALUES ($1,$2,'quewd',$3::text::jsonb,$4,'user')",
        link_id(owner, "file", "fx1"), foreign_id("file", "fx1"), meta, owner,
    ).execute(&db).await.unwrap();

    let router: axum::Router = quewd_router(QuewdRouterState {
        connections: Arc::new(FakeConnectors::new().build()),
        db,
        authorization_state: MacroAuthorizationState::new(Arc::new(NameIsToken)),
        media: Some(MediaSigner::new(&endpoint, key_id, secret, bucket)),
    });
    let call = |who: &'static str| {
        let router = router.clone();
        async move {
            let req = Request::get("/quewd/file-url?fileId=fx1")
                .header("authorization", format!("Bearer {who}"));
            let res = router
                .oneshot(req.body(Body::empty()).unwrap())
                .await
                .unwrap();
            let status = res.status();
            let body: serde_json::Value =
                serde_json::from_slice(&to_bytes(res.into_body(), usize::MAX).await.unwrap())
                    .unwrap_or_default();
            (status, body)
        }
    };
    assert_eq!(call(stranger).await.0, StatusCode::BAD_REQUEST);
    let (status, body) = call("fixture-owner").await;
    assert_eq!(status, StatusCode::OK);
    let url = body["url"].as_str().unwrap();
    let got = reqwest::get(url).await.unwrap();
    assert_eq!(got.status().as_u16(), 200);
    let got = got.bytes().await.unwrap();
    assert_eq!(got.len(), bytes.len());
    assert!(got[..] == bytes[..], "bytes differ");
    // The store checks the signature: a changed one is refused.
    let tampered = url.replace("X-Amz-Signature=", "X-Amz-Signature=0");
    assert_eq!(
        reqwest::get(&tampered).await.unwrap().status().as_u16(),
        403
    );
    println!("fixture bytes match: {} bytes", got.len());
}
