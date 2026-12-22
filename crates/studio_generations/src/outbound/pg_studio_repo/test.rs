use quewd_db_migrator::QUEWD_DB_MIGRATIONS;
use quewd_user_id::user_id::QuewdUserIdStr;
use sqlx::{Pool, Postgres};

use crate::domain::models::{HistoryCursor, HistoryQuery, NewStudioGeneration, StudioMediaType};
use crate::domain::ports::StudioRepo;
use crate::outbound::pg_studio_repo::PgStudioRepo;

const A: &str = "macro|studio-a@test.com";
const B: &str = "macro|studio-b@test.com";

fn user(id: &str) -> QuewdUserIdStr<'_> {
    QuewdUserIdStr::parse_from_str(id).expect("valid user id")
}

fn generation(tool: &str, prompt: &str) -> NewStudioGeneration {
    NewStudioGeneration {
        id: uuid::Uuid::now_v7(),
        tool: tool.into(),
        model: "nano-banana".into(),
        media_type: StudioMediaType::Image,
        prompt: prompt.into(),
        aspect_ratio: Some("3:4".into()),
        url: format!("https://static.example.test/{prompt}.png"),
        static_file_id: Some(uuid::Uuid::now_v7()),
        width: Some(768),
        height: Some(1024),
        document_id: None,
    }
}

fn all(limit: u32) -> HistoryQuery {
    HistoryQuery {
        tool: None,
        before: None,
        limit,
    }
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("studio_users"))
)]
async fn history_is_newest_first_and_pages_by_cursor(pool: Pool<Postgres>) {
    let repo = PgStudioRepo::new(pool);
    let a = user(A);
    for prompt in ["one", "two", "three"] {
        repo.insert(&a, &generation("image", prompt)).await.unwrap();
    }
    repo.insert(&a, &generation("video", "clip")).await.unwrap();

    let rows = repo.list(&a, &all(10)).await.unwrap();
    let prompts: Vec<_> = rows.iter().map(|r| r.prompt.as_str()).collect();
    assert_eq!(prompts, ["clip", "three", "two", "one"]);

    let images = repo
        .list(
            &a,
            &HistoryQuery {
                tool: Some("image".into()),
                ..all(10)
            },
        )
        .await
        .unwrap();
    assert_eq!(images.len(), 3);

    // limit + 1 rows come back so the service can tell more exist.
    let first = repo.list(&a, &all(1)).await.unwrap();
    assert_eq!(first.len(), 2);
    let cursor = HistoryCursor {
        created_at: first[0].created_at,
        id: first[0].id,
    };
    let next = repo
        .list(
            &a,
            &HistoryQuery {
                before: Some(cursor),
                ..all(10)
            },
        )
        .await
        .unwrap();
    assert_eq!(next.first().unwrap().prompt, "three");
}

/// Must not break: no read or write ever reaches another person's History.
#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("studio_users"))
)]
async fn another_persons_history_is_never_read_or_changed(pool: Pool<Postgres>) {
    let repo = PgStudioRepo::new(pool);
    let (a, b) = (user(A), user(B));
    let mine = repo.insert(&a, &generation("image", "mine")).await.unwrap();
    repo.insert(&b, &generation("image", "theirs"))
        .await
        .unwrap();

    let a_rows = repo.list(&a, &all(10)).await.unwrap();
    assert_eq!(a_rows.len(), 1);
    assert_eq!(a_rows[0].prompt, "mine");
    let b_rows = repo.list(&b, &all(10)).await.unwrap();
    assert_eq!(b_rows.len(), 1);
    assert_eq!(b_rows[0].prompt, "theirs");

    assert!(
        repo.set_document(&b, mine.id, "doc-b")
            .await
            .unwrap()
            .is_none()
    );
    assert!(!repo.delete(&b, mine.id).await.unwrap());
    let still = repo.list(&a, &all(10)).await.unwrap();
    assert_eq!(still.len(), 1);
    assert_eq!(still[0].document_id, None);

    let linked = repo
        .set_document(&a, mine.id, "doc-a")
        .await
        .unwrap()
        .unwrap();
    assert_eq!(linked.document_id.as_deref(), Some("doc-a"));
    assert!(repo.delete(&a, mine.id).await.unwrap());
    assert!(repo.list(&a, &all(10)).await.unwrap().is_empty());
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("studio_users"))
)]
async fn the_assets_folder_is_kept_per_person(pool: Pool<Postgres>) {
    let repo = PgStudioRepo::new(pool);
    let (a, b) = (user(A), user(B));
    assert_eq!(repo.assets_folder(&a).await.unwrap(), None);
    assert_eq!(
        repo.set_assets_folder(&a, "folder-1").await.unwrap(),
        "folder-1"
    );
    // A second device that made its own folder gets the first one back.
    assert_eq!(
        repo.set_assets_folder(&a, "folder-2").await.unwrap(),
        "folder-1"
    );
    assert_eq!(
        repo.assets_folder(&a).await.unwrap().as_deref(),
        Some("folder-1")
    );
    assert_eq!(repo.assets_folder(&b).await.unwrap(), None);
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("studio_users"))
)]
async fn a_row_filed_before_it_is_written_is_born_linked(pool: Pool<Postgres>) {
    let repo = PgStudioRepo::new(pool);
    let a = user(A);
    let filed = NewStudioGeneration {
        document_id: Some("doc-filed".into()),
        ..generation("image", "filed")
    };
    let row = repo.insert(&a, &filed).await.unwrap();
    assert_eq!(row.document_id.as_deref(), Some("doc-filed"));
    let rows = repo.list(&a, &all(10)).await.unwrap();
    assert_eq!(rows[0].document_id.as_deref(), Some("doc-filed"));
}
