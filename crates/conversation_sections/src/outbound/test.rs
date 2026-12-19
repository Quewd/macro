use quewd_db_migrator::QUEWD_DB_MIGRATIONS;
use quewd_user_id::user_id::QuewdUserIdStr;
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use super::PgSectionsRepo;
use crate::domain::{SectionsError, SectionsRepo};

const USER_A: &str = "macro|sections-a@quewd.com";
const USER_B: &str = "macro|sections-b@quewd.com";

fn user(id: &str) -> QuewdUserIdStr<'_> {
    QuewdUserIdStr::parse_from_str(id).expect("valid user id")
}

async fn insert_user(pool: &PgPool, id: &str) {
    let macro_user_id = Uuid::now_v7();
    sqlx::query(
        r#"INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES ($1, $2, $2, $2)"#,
    )
    .bind(macro_user_id)
    .bind(id)
    .execute(pool)
    .await
    .expect("macro_user should insert");
    sqlx::query(r#"INSERT INTO "User" (id, email, macro_user_id) VALUES ($1, $1, $2)"#)
        .bind(id)
        .bind(macro_user_id)
        .execute(pool)
        .await
        .expect("user should insert");
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_user_reads_back_what_they_wrote_and_nobody_else_sees_it(pool: PgPool) {
    insert_user(&pool, USER_A).await;
    insert_user(&pool, USER_B).await;
    let repo = PgSectionsRepo::new(pool);
    assert_eq!(repo.get(&user(USER_A)).await.unwrap(), None);

    let first = json!({ "version": 1, "sections": [] });
    assert_eq!(repo.put(&user(USER_A), &first, 0).await.unwrap(), 1);
    let second = json!({ "version": 1, "sections": [{ "id": "s", "name": "Work" }] });
    assert_eq!(repo.put(&user(USER_A), &second, 1).await.unwrap(), 2);

    let stored = repo.get(&user(USER_A)).await.unwrap().expect("stored");
    assert_eq!((stored.version, stored.document), (2, second));
    assert_eq!(repo.get(&user(USER_B)).await.unwrap(), None);
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_write_from_a_stale_read_is_a_conflict(pool: PgPool) {
    insert_user(&pool, USER_A).await;
    let repo = PgSectionsRepo::new(pool);
    let doc = json!({ "version": 1, "sections": [] });
    repo.put(&user(USER_A), &doc, 0).await.unwrap();
    // A second device that read nothing, and one that read an old version.
    assert!(matches!(
        repo.put(&user(USER_A), &doc, 0).await,
        Err(SectionsError::Conflict)
    ));
    repo.put(&user(USER_A), &doc, 1).await.unwrap();
    assert!(matches!(
        repo.put(&user(USER_A), &doc, 1).await,
        Err(SectionsError::Conflict)
    ));
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn deleting_the_user_deletes_their_sections(pool: PgPool) {
    insert_user(&pool, USER_A).await;
    let repo = PgSectionsRepo::new(pool.clone());
    repo.put(&user(USER_A), &json!({ "version": 1, "sections": [] }), 0)
        .await
        .unwrap();
    sqlx::query(r#"DELETE FROM "User" WHERE id = $1"#)
        .bind(USER_A)
        .execute(&pool)
        .await
        .unwrap();
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM user_conversation_sections")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(left, 0);
}
