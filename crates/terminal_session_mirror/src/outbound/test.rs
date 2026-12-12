use chrono::{TimeZone, Utc};
use quewd_db_migrator::MACRO_DB_MIGRATIONS;
use quewd_user_id::user_id::MacroUserIdStr;
use sqlx::PgPool;
use uuid::Uuid;

use super::*;
use crate::domain::models::SessionId;

const ERIC: &str = "macro|eric@quewd.local";
const SOMEONE: &str = "macro|someone@example.com";

fn user(id: &str) -> MacroUserIdStr<'_> {
    MacroUserIdStr::parse_from_str(id).expect("valid user id")
}

async fn insert_user(pool: &PgPool, id: &str) {
    let macro_user_id = Uuid::now_v7();
    sqlx::query!(
        r#"INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES ($1, $2, $2, $2)"#,
        macro_user_id,
        id,
    )
    .execute(pool)
    .await
    .expect("macro_user should insert");
    sqlx::query!(
        r#"INSERT INTO "User" (id, email, macro_user_id) VALUES ($1, $1, $2)"#,
        id,
        macro_user_id,
    )
    .execute(pool)
        .await
        .expect("user should insert");
}

fn session(source: SessionSource, id: &str, minute: u32) -> MirroredSession {
    MirroredSession {
        source,
        id: SessionId::try_from(id.to_owned()).expect("id"),
        title: format!("title {id}"),
        project: "app".to_owned(),
        cwd: "/w/app".to_owned(),
        started_in: "terminal".to_owned(),
        last_activity_at: Utc.with_ymd_and_hms(2026, 12, 11, 10, minute, 0).unwrap(),
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_computer_replaces_its_rows_newest_first_and_only_for_its_owner(pool: PgPool) {
    insert_user(&pool, ERIC).await;
    insert_user(&pool, SOMEONE).await;
    let repo = PgMirrorRepo::new(pool);
    let studio = ComputerName::try_from("Mac Studio".to_owned()).unwrap();
    let laptop = ComputerName::try_from("MacBook".to_owned()).unwrap();

    repo.replace(&user(ERIC), &studio, &[session(SessionSource::Codex, "old", 1)])
        .await
        .unwrap();
    repo.replace(&user(ERIC), &laptop, &[session(SessionSource::Grok, "lap", 2)])
        .await
        .unwrap();
    repo.replace(
        &user(ERIC),
        &studio,
        &[
            session(SessionSource::ClaudeCode, "a", 3),
            session(SessionSource::Codex, "b", 4),
        ],
    )
    .await
    .unwrap();

    let listed: Vec<String> = repo
        .list(&user(ERIC), 10)
        .await
        .unwrap()
        .into_iter()
        .map(|row| format!("{}:{}:{}", row.computer.as_str(), row.session.source, row.session.id.as_str()))
        .collect();
    assert_eq!(listed, ["Mac Studio:codex:b", "Mac Studio:claudeCode:a", "MacBook:grok:lap"]);
    assert!(repo.list(&user(SOMEONE), 10).await.unwrap().is_empty());
    assert_eq!(repo.list(&user(ERIC), 1).await.unwrap().len(), 1);
}
