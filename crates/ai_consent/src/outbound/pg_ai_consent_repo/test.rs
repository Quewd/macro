use quewd_db_migrator::QUEWD_DB_MIGRATIONS;
use quewd_user_id::user_id::QuewdUserIdStr;
use sqlx::{Pool, Postgres};

use crate::domain::models::AiConsent;
use crate::domain::ports::AiConsentRepo;
use crate::outbound::pg_ai_consent_repo::PgAiConsentRepo;

fn user(id: &str) -> QuewdUserIdStr<'_> {
    QuewdUserIdStr::parse_from_str(id).expect("valid user id")
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("consent_users"))
)]
async fn records_and_replaces_the_agreement(pool: Pool<Postgres>) {
    let repo = PgAiConsentRepo::new(pool);
    let user_id = user("macro|consent@test.com");

    assert_eq!(repo.get(&user_id).await.unwrap(), Some(AiConsent::default()));

    let first = repo.agree(&user_id, 1).await.unwrap().expect("stored");
    assert_eq!(first.version, Some(1));
    assert!(first.accepted_at.is_some());
    assert_eq!(repo.get(&user_id).await.unwrap(), Some(first.clone()));

    let second = repo.agree(&user_id, 2).await.unwrap().expect("stored");
    assert_eq!(second.version, Some(2));
    assert!(second.accepted_at >= first.accepted_at);
    assert_eq!(repo.get(&user_id).await.unwrap(), Some(second));
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_missing_user_reads_and_writes_nothing(pool: Pool<Postgres>) {
    let repo = PgAiConsentRepo::new(pool);
    let user_id = user("macro|nobody@test.example.com");

    assert_eq!(repo.get(&user_id).await.unwrap(), None);
    assert_eq!(repo.agree(&user_id, 1).await.unwrap(), None);
}
