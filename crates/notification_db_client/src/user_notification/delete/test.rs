use super::*;
use quewd_db_migrator::QUEWD_DB_MIGRATIONS;
use sqlx::{Pool, Postgres};

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("user_notifications"))
)]
async fn test_delete_user_notification(pool: Pool<Postgres>) -> anyhow::Result<()> {
    delete_user_notification(
        &pool,
        "0193b1ea-a542-7589-893b-2b4a509c1e74",
        "macro|user@user.example.com",
    )
    .await?;

    Ok(())
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("user_notifications"))
)]
async fn test_bulk_delete_user_notification(pool: Pool<Postgres>) -> anyhow::Result<()> {
    bulk_delete_user_notification(
        &pool,
        "macro|user@user.example.com",
        &vec![
            quewd_uuid::string_to_uuid("0193b1ea-a542-7589-893b-2b4a509c1e76")?,
            quewd_uuid::string_to_uuid("0193b1ea-a542-7589-893b-2b4a509c1e75")?,
        ],
    )
    .await?;

    Ok(())
}
