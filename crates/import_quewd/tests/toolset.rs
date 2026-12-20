//! The iQ library tools see only the signed-in person's own rows.
//! `QUEWD_TEST_DATABASE_URL=... cargo test -p import_quewd --features toolset --test toolset`
#![cfg(feature = "toolset")]
use import_quewd::ids::{foreign_id, link_id};
use import_quewd::toolset::{LibraryToolContext, list_items, read_file};
use serde_json::{Value, json};

fn uid(name: &str) -> String {
    format!("macro|{name}-library-tools@example.com")
}

async fn db() -> sqlx::PgPool {
    #[expect(
        clippy::disallowed_methods,
        reason = "the test runner sets the database URL"
    )]
    let url = std::env::var("QUEWD_TEST_DATABASE_URL").expect("set QUEWD_TEST_DATABASE_URL");
    sqlx::PgPool::connect(&url).await.expect("connect")
}

async fn link(db: &sqlx::PgPool, who: &str, kind: &str, id: &str, meta: Value) {
    let owner = uid(who);
    sqlx::query("INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) VALUES ($1,$2,'quewd',$3,$4,'user')")
        .bind(link_id(&owner, kind, id))
        .bind(foreign_id(kind, id))
        .bind(meta)
        .bind(&owner)
        .execute(db)
        .await
        .expect("insert");
}

#[tokio::test]
async fn lists_and_reads_only_the_callers_own_items() {
    let db = db().await;
    let owners = [uid("ann"), uid("bob")];
    sqlx::query("DELETE FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id = ANY($1)")
        .bind(&owners[..])
        .execute(&db)
        .await
        .expect("clear");
    link(
        &db,
        "ann",
        "folder",
        "f1",
        json!({"name": "Brand", "path": "Brand"}),
    )
    .await;
    link(
        &db,
        "ann",
        "folder",
        "f2",
        json!({"name": "Raw", "path": "Brand/Raw"}),
    )
    .await;
    link(&db, "ann", "file", "a1", json!({"name": "brief.md", "type": "document", "mime": "text/markdown", "size": 10, "folderId": "f1"})).await;
    link(
        &db,
        "ann",
        "file",
        "a2",
        json!({"name": "loose.mp4", "type": "video", "mime": "video/mp4", "size": 99}),
    )
    .await;
    link(
        &db,
        "bob",
        "file",
        "b1",
        json!({"name": "secret.md", "type": "document", "folderId": "f1"}),
    )
    .await;

    let top = list_items(&db, &owners[0], None, None).await.expect("top");
    assert_eq!(
        top.folders
            .iter()
            .map(|f| f.id.as_str())
            .collect::<Vec<_>>(),
        ["f1"]
    );
    assert_eq!(
        top.files.iter().map(|f| f.id.as_str()).collect::<Vec<_>>(),
        ["a2"]
    );

    let inside = list_items(&db, &owners[0], Some("f1"), None)
        .await
        .expect("inside");
    assert_eq!(
        inside
            .folders
            .iter()
            .map(|f| f.id.as_str())
            .collect::<Vec<_>>(),
        ["f2"]
    );
    assert_eq!(
        inside
            .files
            .iter()
            .map(|f| f.id.as_str())
            .collect::<Vec<_>>(),
        ["a1"]
    );

    let found = list_items(&db, &owners[0], None, Some("BRIEF"))
        .await
        .expect("search");
    assert_eq!(found.files.len(), 1);

    // Bob's file is invisible to Ann, and Bob cannot open Ann's folder.
    assert!(list_items(&db, &owners[1], Some("f1"), None).await.is_err());
    let ctx = LibraryToolContext::new(db.clone(), None);
    assert!(read_file(&ctx, &owners[0], "b1", None).await.is_err());

    // A video is details only: no text, no download attempted.
    let video = read_file(&ctx, &owners[0], "a2", None)
        .await
        .expect("video");
    assert!(video.text.is_none());
    assert!(video.note.is_some());
}
