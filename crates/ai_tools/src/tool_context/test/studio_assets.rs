//! The Studio shelf against the real project, document and access services
//! on Postgres; only the storage and static-file endpoints are mocked.

use super::import_link_access::host;
use crate::tool_context::studio_assets::StudioAssetsShelf;
use entity_access::domain::{
    models::{BotAccessScope, EntityType, ViewAccessLevel},
    ports::EntityAccessService,
};
use image_generation::domain::models::{StoredGeneratedImage, StoredImage};
use model_owner::CreationPrincipal;
use quewd_user_id::{cowlike::CowLike, user_id::QuewdUserIdStr};
use sqlx::PgPool;
use studio_generations::domain::ports::{AssetsShelf, Filed};
use uuid::Uuid;
use wiremock::{
    Mock, ResponseTemplate,
    matchers::{method, path, path_regex},
};

/// A 1x1 transparent PNG.
const PNG: &[u8] = &[
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0b, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x60, 0x00, 0x02, 0x00,
    0x00, 0x05, 0x00, 0x01, 0x7a, 0x5e, 0xab, 0x3f, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
    0xae, 0x42, 0x60, 0x82,
];

async fn person(pool: &PgPool, name: &str) -> anyhow::Result<QuewdUserIdStr<'static>> {
    let user = QuewdUserIdStr::parse_from_str(&format!(
        "macro|studio-{name}-{}@example.com",
        Uuid::now_v7()
    ))?
    .into_owned();
    let id = Uuid::now_v7();
    sqlx::query!(
        "INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES ($1, $2, $2, $2)",
        id,
        user.as_ref()
    )
    .execute(pool)
    .await?;
    sqlx::query!(
        r#"INSERT INTO "User" (id, email, macro_user_id) VALUES ($1, $1, $2)"#,
        user.as_ref(),
        id
    )
    .execute(pool)
    .await?;
    Ok(user)
}

fn image(id: Uuid) -> StoredGeneratedImage {
    StoredGeneratedImage {
        markdown: String::new(),
        static_file: StoredImage {
            id,
            url: format!("https://static.example.test/file/{id}"),
        },
        mime_type: "image/png".into(),
        size_bytes: PNG.len(),
        width: 1,
        height: 1,
        note: None,
    }
}

#[sqlx::test(migrator = "quewd_db_migrator::QUEWD_DB_MIGRATIONS")]
async fn an_image_is_filed_into_the_persons_own_studio_folder(pool: PgPool) -> anyhow::Result<()> {
    let host = host::host(&pool).await;
    let file = Uuid::now_v7();
    Mock::given(method("GET"))
        .and(path(format!("/file/{file}")))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("content-type", "image/png")
                .set_body_bytes(PNG),
        )
        .mount(&host.http)
        .await;
    Mock::given(method("PUT"))
        .and(path_regex(r"^/test/.+"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&host.http)
        .await;
    let shelf = StudioAssetsShelf::new(
        host.documents.clone(),
        host.creator.project_service.clone(),
        std::sync::Arc::new(static_file::outbound::CdnStaticFileRepo::new(
            host.http.uri(),
        )),
        host.http.uri(),
    );
    let alice = person(&pool, "alice").await?;
    let bob = person(&pool, "bob").await?;
    let as_alice = CreationPrincipal::User(alice.clone());
    // A stored image's address is the static file service's own permalink.
    let stored = Uuid::now_v7();
    assert_eq!(
        shelf.stored_image_url(stored),
        format!("{}/file/{stored}", host.http.uri())
    );

    let folder = shelf.make_folder(&as_alice).await?;
    let filed = shelf
        .file_image(&as_alice, &folder, "a-fox-abc123.png", &image(file))
        .await?;
    let Filed::Document(document) = filed else {
        anyhow::bail!("expected a document, got {filed:?}");
    };

    // The folder and the copy belong to Alice, and the copy is in the folder.
    let owner: String = sqlx::query_scalar!(
        r#"SELECT owner AS "owner!" FROM "Document" WHERE id = $1"#,
        document
    )
    .fetch_one(&pool)
    .await?;
    assert_eq!(owner, alice.as_ref());
    let in_folder: Option<String> = sqlx::query_scalar!(
        r#"SELECT "projectId" FROM "Document" WHERE id = $1"#,
        document
    )
    .fetch_one(&pool)
    .await?;
    assert_eq!(in_folder.as_deref(), Some(folder.as_str()));

    let uploads = host
        .http
        .received_requests()
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|request| request.method.as_str() == "PUT")
        .collect::<Vec<_>>();
    assert_eq!(uploads.len(), 1, "the image bytes are uploaded once");
    assert_eq!(uploads[0].body, PNG);

    // Bob cannot see Alice's Studio folder, so nothing is ever filed there
    // for him: it counts as gone and he gets his own.
    let bobs_view = host
        .documents
        .entity_access_service
        .generate_bot_entity_access_receipt::<ViewAccessLevel>(
            host.documents.actor,
            BotAccessScope::user(bob.clone()),
            &folder,
            EntityType::Project,
        )
        .await;
    assert!(bobs_view.is_err(), "another person cannot reach the folder");
    assert_eq!(
        shelf
            .file_image(
                &CreationPrincipal::User(bob.clone()),
                &folder,
                "x.png",
                &image(file)
            )
            .await?,
        Filed::FolderGone
    );

    // Only Alice owns her copy, so a retried record links it only for her.
    assert!(shelf.owns(&as_alice, &document).await);
    assert!(!shelf.owns(&CreationPrincipal::User(bob), &document).await);
    Ok(())
}

#[sqlx::test(migrator = "quewd_db_migrator::QUEWD_DB_MIGRATIONS")]
async fn a_trashed_studio_folder_counts_as_gone(pool: PgPool) -> anyhow::Result<()> {
    let host = host::host(&pool).await;
    let shelf = StudioAssetsShelf::new(
        host.documents.clone(),
        host.creator.project_service.clone(),
        std::sync::Arc::new(static_file::outbound::CdnStaticFileRepo::new(
            host.http.uri(),
        )),
        host.http.uri(),
    );
    let alice = person(&pool, "alice").await?;
    let as_alice = CreationPrincipal::User(alice);
    let folder = shelf.make_folder(&as_alice).await?;
    sqlx::query!(
        r#"UPDATE "Project" SET "deletedAt" = now() WHERE id = $1"#,
        folder
    )
    .execute(&pool)
    .await?;
    assert_eq!(
        shelf
            .file_image(&as_alice, &folder, "x.png", &image(Uuid::now_v7()))
            .await?,
        Filed::FolderGone
    );
    Ok(())
}
