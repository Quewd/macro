use chrono::{TimeZone, Utc};
use quewd_db_migrator::MACRO_DB_MIGRATIONS;
use quewd_user_id::user_id::MacroUserIdStr;
use sqlx::PgPool;
use uuid::Uuid;

use super::*;
use crate::domain::models::SessionId;
use crate::domain::ports::{Limits, Replaced};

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

    repo.replace(&user(ERIC), &studio, &[session(SessionSource::Codex, "old", 1)], limits())
        .await
        .unwrap();
    repo.replace(&user(ERIC), &laptop, &[session(SessionSource::Grok, "lap", 2)], limits())
        .await
        .unwrap();
    repo.replace(
        &user(ERIC),
        &studio,
        &[
            session(SessionSource::ClaudeCode, "a", 3),
            session(SessionSource::Codex, "b", 4),
        ],
        limits(),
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

fn limits() -> Limits {
    Limits {
        max_computers: 3,
        stale_after_days: 30,
    }
}

fn named(name: &str) -> ComputerName {
    ComputerName::try_from(name.to_owned()).unwrap()
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn stale_computers_drop_out_and_a_new_one_past_the_cap_is_refused(pool: PgPool) {
    insert_user(&pool, ERIC).await;
    let repo = PgMirrorRepo::new(pool.clone());
    let one = [session(SessionSource::Codex, "x", 1)];
    for name in ["A", "B", "C"] {
        assert_eq!(repo.replace(&user(ERIC), &named(name), &one, limits()).await.unwrap(), Replaced::Done);
    }
    assert_eq!(
        repo.replace(&user(ERIC), &named("D"), &one, limits()).await.unwrap(),
        Replaced::TooManyComputers
    );
    // A known computer still updates at the cap.
    assert_eq!(repo.replace(&user(ERIC), &named("A"), &one, limits()).await.unwrap(), Replaced::Done);

    sqlx::query!(
        "UPDATE terminal_session_mirror SET synced_at = now() - interval '31 days' WHERE computer = 'B'"
    )
    .execute(&pool)
    .await
    .unwrap();
    let listed: Vec<String> = repo
        .list(&user(ERIC), 10)
        .await
        .unwrap()
        .into_iter()
        .map(|row| row.computer.as_str().to_owned())
        .collect();
    assert!(!listed.contains(&"B".to_owned()), "{listed:?}");
    assert_eq!(repo.replace(&user(ERIC), &named("D"), &one, limits()).await.unwrap(), Replaced::Done);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn lists_sent_at_the_same_moment_both_land_whole(pool: PgPool) {
    insert_user(&pool, ERIC).await;
    let repo = PgMirrorRepo::new(pool);
    let studio = named("Mac Studio");
    let first: Vec<_> = (0..50).map(|i| session(SessionSource::Codex, &format!("a{i}"), 1)).collect();
    let second: Vec<_> = (0..50).map(|i| session(SessionSource::Codex, &format!("a{i}"), 2)).collect();
    let eric = user(ERIC);
    for _ in 0..10 {
        let (a, b) = tokio::join!(
            repo.replace(&eric, &studio, &first, limits()),
            repo.replace(&eric, &studio, &second, limits()),
        );
        a.unwrap();
        b.unwrap();
        assert_eq!(repo.list(&user(ERIC), 500).await.unwrap().len(), 50);
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn chats_imported_from_chatgpt_claude_and_grok_are_kept_too(pool: PgPool) {
    insert_user(&pool, ERIC).await;
    let repo = PgMirrorRepo::new(pool);
    let mac = ComputerName::try_from("Mac Studio".to_owned()).unwrap();
    let imported = [
        session(SessionSource::ChatGpt, "6a1f0c2e-1111-4222-8333-444455556666", 1),
        session(SessionSource::ClaudeAi, "0b6e4a90-2222-4333-8444-555566667777", 2),
        session(SessionSource::GrokChat, "9c2d1e00-3333-4444-8555-666677778888", 3),
    ];
    repo.replace(&user(ERIC), &mac, &imported, limits()).await.unwrap();
    let sources: Vec<String> = repo
        .list(&user(ERIC), 10)
        .await
        .unwrap()
        .into_iter()
        .map(|row| row.session.source.to_string())
        .collect();
    assert_eq!(sources, ["grokChat", "claudeAi", "chatGpt"]);
}
