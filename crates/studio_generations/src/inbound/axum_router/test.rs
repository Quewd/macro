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

/// Token `a` signs in as one account, `b` as another, `m` as A holding an
/// account manager's credential for B; anything else fails.
#[derive(Clone)]
struct TwoAccounts;

impl QuewdAuthorizationService for TwoAccounts {
    async fn authorize(&self, jwt: &str) -> Result<UserContext, Report<QuewdAuthorizationError>> {
        let user_id = match jwt {
            "a" => "macro|studio-a@test.com",
            "b" | "m" => "macro|studio-b@test.com",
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
        let mut credential = self
            .authorize(jwt)
            .await
            .map(ValidatedCredential::session)?;
        if jwt == "m" {
            credential.origin = quewd_authorization::CredentialOrigin::AccountManager(
                quewd_authorization::AccountManagerCredential {
                    grant_id: uuid::Uuid::nil(),
                    manager_user_id: "macro|studio-a@test.com".to_string().try_into().unwrap(),
                },
            );
        }
        Ok(credential)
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
        let id = uuid::Uuid::now_v7();
        Ok(StoredGeneratedImage {
            markdown: String::new(),
            static_file: StoredImage {
                id,
                url: format!("https://static.example.test/file/{id}"),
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
    let (status, _) = send(&app, "POST", &format!("{row}/assets"), Some("b"), None).await;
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

/// Files every image, slowly enough that two devices overlap.
struct SlowShelf {
    filed: std::sync::Mutex<Vec<String>>,
    removed: std::sync::Mutex<Vec<String>>,
    /// Both devices are filing before either links.
    both_filing: tokio::sync::Barrier,
}

impl SlowShelf {
    fn new() -> Self {
        Self::waiting_for(2)
    }

    /// Filing goes through once `devices` are filing.
    fn waiting_for(devices: usize) -> Self {
        Self {
            filed: Default::default(),
            removed: Default::default(),
            both_filing: tokio::sync::Barrier::new(devices),
        }
    }
}

#[async_trait::async_trait]
impl crate::domain::ports::AssetsShelf for SlowShelf {
    async fn make_folder(&self, _principal: &CreationPrincipal) -> anyhow::Result<String> {
        Ok("folder-1".into())
    }

    async fn file_image(
        &self,
        _principal: &CreationPrincipal,
        _folder_id: &str,
        _file_name: &str,
        _image: &StoredGeneratedImage,
    ) -> anyhow::Result<crate::domain::ports::Filed> {
        let document = {
            let mut filed = self.filed.lock().unwrap();
            let document = format!("doc-{}", filed.len() + 1);
            filed.push(document.clone());
            document
        };
        self.both_filing.wait().await;
        Ok(crate::domain::ports::Filed::Document(document))
    }

    async fn remove(
        &self,
        _principal: &CreationPrincipal,
        document_id: &str,
    ) -> anyhow::Result<()> {
        self.removed.lock().unwrap().push(document_id.to_string());
        Ok(())
    }

    async fn is_stored_image(&self, _static_file_id: uuid::Uuid) -> anyhow::Result<bool> {
        Ok(true)
    }

    async fn owns(&self, _principal: &CreationPrincipal, _document_id: &str) -> bool {
        false
    }

    fn stored_image_url(&self, static_file_id: uuid::Uuid) -> String {
        format!("https://static.example.test/file/{static_file_id}")
    }
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("studio_users"))
)]
async fn two_devices_saving_one_image_leave_one_copy(pool: Pool<Postgres>) {
    // The image is made while Assets is unreachable, so it starts unsaved.
    let (status, made) = send(
        &app(pool.clone()),
        "POST",
        "/studio/generations/image",
        Some("a"),
        Some(json!({ "prompt": "a red fox" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{made}");
    assert_eq!(made["documentId"], Value::Null);
    let save = format!(
        "/studio/generations/{}/assets",
        made["id"].as_str().unwrap()
    );

    let shelf = Arc::new(SlowShelf::new());
    let service = StudioServiceImpl::new(PgStudioRepo::new(pool), Arc::new(FakeImages))
        .with_shelf(shelf.clone());
    let app = studio_router(StudioRouterState::new(
        Arc::new(service),
        QuewdAuthorizationState::new(Arc::new(TwoAccounts)),
    ));
    let (phone, laptop) = tokio::join!(
        send(&app, "POST", &save, Some("a"), None),
        send(&app, "POST", &save, Some("a"), None),
    );

    assert_eq!(phone.0, StatusCode::OK, "{}", phone.1);
    assert_eq!(laptop.0, StatusCode::OK, "{}", laptop.1);
    // Both devices see the same copy; the other one was taken back.
    assert_eq!(phone.1["documentId"], laptop.1["documentId"]);
    let filed = shelf.filed.lock().unwrap().clone();
    let removed = shelf.removed.lock().unwrap().clone();
    assert_eq!(filed.len(), 2, "both devices filed before either linked");
    assert_eq!(removed.len(), 1, "the losing copy is removed");
    let kept = phone.1["documentId"].as_str().unwrap();
    assert!(filed.iter().any(|doc| doc == kept));
    assert!(!removed.iter().any(|doc| doc == kept));
}

/// What a made image's failed History write answered, for `/record`.
fn record_body(made: &Value, generation_id: &str) -> Value {
    json!({
        "generationId": generation_id,
        "staticFileId": made["staticFileId"],
        "url": made["url"],
        "prompt": made["prompt"],
    })
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("studio_users"))
)]
async fn no_one_records_into_or_retries_another_accounts_history(pool: Pool<Postgres>) {
    let shelf = Arc::new(SlowShelf::waiting_for(1));
    let service = StudioServiceImpl::new(PgStudioRepo::new(pool.clone()), Arc::new(FakeImages))
        .with_shelf(shelf);
    let with_shelf = studio_router(StudioRouterState::new(
        Arc::new(service),
        QuewdAuthorizationState::new(Arc::new(TwoAccounts)),
    ));
    let app = app(pool);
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
    let a_before = send(&app, "GET", "/studio/generations", Some("a"), None)
        .await
        .1;

    // B replays A's row: never answered A's row, never changes it.
    let (status, body) = send(
        &with_shelf,
        "POST",
        "/studio/generations/record",
        Some("b"),
        Some(record_body(&made, &id)),
    )
    .await;
    assert_ne!(status, StatusCode::OK, "{body}");
    assert_ne!(body["id"], json!(id), "B was answered A's row");
    // A manager holding B's credential can neither record nor save for B.
    for path in [
        "/studio/generations/record".to_string(),
        format!("/studio/generations/{id}/assets"),
    ] {
        let (status, _) = send(
            &with_shelf,
            "POST",
            &path,
            Some("m"),
            Some(record_body(&made, &uuid::Uuid::now_v7().to_string())),
        )
        .await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{path}");
    }
    assert_eq!(
        send(&app, "GET", "/studio/generations", Some("a"), None)
            .await
            .1,
        a_before
    );
    let (_, b_page) = send(&app, "GET", "/studio/generations", Some("b"), None).await;
    assert_eq!(b_page["generations"], json!([]));

    // A's own retry under a fresh id lands in A's History only.
    let fresh = uuid::Uuid::now_v7().to_string();
    let (status, kept) = send(
        &with_shelf,
        "POST",
        "/studio/generations/record",
        Some("a"),
        Some(record_body(&made, &fresh)),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{kept}");
    assert_eq!(kept["id"], json!(fresh));
    let (_, b_page) = send(&app, "GET", "/studio/generations", Some("b"), None).await;
    assert_eq!(b_page["generations"], json!([]));
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("studio_users"))
)]
async fn a_recorded_image_keeps_its_own_address_not_one_the_caller_sends(pool: Pool<Postgres>) {
    let shelf = Arc::new(SlowShelf::waiting_for(1));
    let service = StudioServiceImpl::new(PgStudioRepo::new(pool.clone()), Arc::new(FakeImages))
        .with_shelf(shelf);
    let app = studio_router(StudioRouterState::new(
        Arc::new(service),
        QuewdAuthorizationState::new(Arc::new(TwoAccounts)),
    ));
    let file = uuid::Uuid::now_v7();
    let (status, kept) = send(
        &app,
        "POST",
        "/studio/generations/record",
        Some("a"),
        Some(json!({
            "generationId": uuid::Uuid::now_v7(),
            "staticFileId": file,
            "url": format!("https://anything.example/file/{file}"),
            "prompt": "a red fox",
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{kept}");
    assert_eq!(
        kept["url"],
        json!(format!("https://static.example.test/file/{file}"))
    );
    let (_, page) = send(&app, "GET", "/studio/generations", Some("a"), None).await;
    assert_eq!(
        page["generations"][0]["url"],
        json!(format!("https://static.example.test/file/{file}"))
    );
}
