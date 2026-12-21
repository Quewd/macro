//! The HTTP surface end to end on a real database: a signed-out caller gets
//! nothing, and one account can neither read, link nor remove another's History.

use std::sync::Arc;

use axum::body::{Body, to_bytes};
use axum::http::{Request, StatusCode};
use image_generation::domain::models::{
    GenerateImageError, NewGeneratedImage, StoredGeneratedImage, StoredImage,
};
use image_generation::domain::ports::ImageGenerationService;
use model_owner::CreationPrincipal;
use model_user::UserContext;
use quewd_authorization::{
    InternalIdentityClaims, QuewdAuthorizationError, QuewdAuthorizationService,
    QuewdAuthorizationState, ValidatedCredential,
};
use quewd_db_migrator::QUEWD_DB_MIGRATIONS;
use rootcause::Report;
use serde_json::{Value, json};
use sqlx::{Pool, Postgres};
use tower::ServiceExt as _;

use super::{StudioRouterState, studio_router};
use crate::domain::service::StudioServiceImpl;
use crate::outbound::pg_studio_repo::PgStudioRepo;

/// Token `a` signs in as one account, `b` as another; anything else fails.
#[derive(Clone)]
struct TwoAccounts;

impl QuewdAuthorizationService for TwoAccounts {
    async fn authorize(&self, jwt: &str) -> Result<UserContext, Report<QuewdAuthorizationError>> {
        let user_id = match jwt {
            "a" => "macro|studio-a@test.com",
            "b" => "macro|studio-b@test.com",
            _ => return Err(Report::new(QuewdAuthorizationError::InvalidCredentials)),
        };
        Ok(UserContext {
            user_id: user_id.to_owned(),
            fusion_user_id: format!("fusion-{jwt}"),
            permissions: None,
            organization_id: None,
        })
    }

    async fn authorize_identity(
        &self,
        jwt: &str,
    ) -> Result<ValidatedCredential, Report<QuewdAuthorizationError>> {
        self.authorize(jwt).await.map(ValidatedCredential::session)
    }

    async fn authorize_internal(
        &self,
        _provided_key: &str,
        _claims: InternalIdentityClaims,
    ) -> Result<Option<UserContext>, Report<QuewdAuthorizationError>> {
        Err(Report::new(QuewdAuthorizationError::InvalidCredentials))
    }
}

/// Stands in for the paid image model: never calls a provider.
struct FakeImages;

impl ImageGenerationService for FakeImages {
    async fn create_generated_image(
        &self,
        _principal: &CreationPrincipal,
        _image: NewGeneratedImage,
    ) -> Result<StoredGeneratedImage, GenerateImageError> {
        Ok(StoredGeneratedImage {
            markdown: String::new(),
            static_file: StoredImage {
                id: uuid::Uuid::now_v7(),
                url: "https://static.example.test/fox.png".into(),
            },
            mime_type: "image/png".into(),
            size_bytes: 10,
            width: 1024,
            height: 1024,
            note: None,
        })
    }
}

fn app(pool: Pool<Postgres>) -> axum::Router {
    let service = StudioServiceImpl::new(PgStudioRepo::new(pool), Arc::new(FakeImages));
    studio_router(StudioRouterState::new(
        Arc::new(service),
        QuewdAuthorizationState::new(Arc::new(TwoAccounts)),
    ))
}

async fn send(
    app: &axum::Router,
    method: &str,
    uri: &str,
    token: Option<&str>,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(token) = token {
        builder = builder.header("authorization", format!("Bearer {token}"));
    }
    let request = match body {
        Some(body) => builder
            .header("content-type", "application/json")
            .body(Body::from(body.to_string())),
        None => builder.body(Body::empty()),
    }
    .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
    let json = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, json)
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("studio_users"))
)]
async fn one_account_never_reaches_another_accounts_history(pool: Pool<Postgres>) {
    let app = app(pool);

    // Signed out: nothing.
    let (status, _) = send(&app, "GET", "/studio/generations?tool=image", None, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Account A makes a picture.
    let (status, made) = send(
        &app,
        "POST",
        "/studio/generations/image",
        Some("a"),
        Some(json!({ "prompt": "a red fox" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{made}");
    let id = made["id"].as_str().unwrap().to_owned();

    // Account B sees none of it, and cannot link or remove it.
    let (status, page) = send(
        &app,
        "GET",
        "/studio/generations?tool=image",
        Some("b"),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(page["generations"], json!([]));
    let row = format!("/studio/generations/{id}");
    let (status, _) = send(
        &app,
        "PATCH",
        &row,
        Some("b"),
        Some(json!({ "documentId": "doc-of-b" })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = send(&app, "DELETE", &row, Some("b"), None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // A still has it, unlinked, and can remove it.
    let (_, page) = send(
        &app,
        "GET",
        "/studio/generations?tool=image",
        Some("a"),
        None,
    )
    .await;
    assert_eq!(page["generations"][0]["id"], json!(id));
    assert_eq!(page["generations"][0]["documentId"], Value::Null);
    let (status, _) = send(&app, "DELETE", &row, Some("a"), None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("studio_users"))
)]
async fn the_first_saved_assets_folder_is_kept(pool: Pool<Postgres>) {
    let app = app(pool);
    let put = |folder: &'static str| {
        let app = app.clone();
        async move {
            send(
                &app,
                "PUT",
                "/studio/assets-folder",
                Some("a"),
                Some(json!({ "folderId": folder })),
            )
            .await
        }
    };
    let (status, kept) = put("folder-1").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(kept["folderId"], json!("folder-1"));
    // A second device that made its own folder is told to use the first.
    let (_, kept) = put("folder-2").await;
    assert_eq!(kept["folderId"], json!("folder-1"));
    let (_, other) = send(&app, "GET", "/studio/assets-folder", Some("b"), None).await;
    assert_eq!(other["folderId"], Value::Null);

    // Forgetting a folder that is no longer the saved one changes nothing;
    // forgetting the saved one lets the next save make a new folder.
    let forget = |folder: &'static str| {
        let app = app.clone();
        async move {
            send(
                &app,
                "DELETE",
                "/studio/assets-folder",
                Some("a"),
                Some(json!({ "folderId": folder })),
            )
            .await
        }
    };
    assert_eq!(forget("folder-2").await.0, StatusCode::NO_CONTENT);
    let (_, kept) = send(&app, "GET", "/studio/assets-folder", Some("a"), None).await;
    assert_eq!(kept["folderId"], json!("folder-1"));
    assert_eq!(forget("folder-1").await.0, StatusCode::NO_CONTENT);
    let (_, kept) = send(&app, "GET", "/studio/assets-folder", Some("a"), None).await;
    assert_eq!(kept["folderId"], Value::Null);
    let (_, kept) = put("folder-3").await;
    assert_eq!(kept["folderId"], json!("folder-3"));
}
