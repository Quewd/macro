use sqlx::{Pool, Postgres};

/// CI clones every test database from a `template1` that already holds the macrodb
/// schema (`just setup_test_template`). This test builds its own schema, so it
/// starts from an empty `public` schema.
const EMPTY_PUBLIC_SCHEMA: &str = "DROP SCHEMA public CASCADE; CREATE SCHEMA public;";

const MIGRATION: &str =
    include_str!("../migrations/20261210125848_downgrade_call_channel_edit_grants.sql");

/// A live call (c1) and an archived call (c2) made in their channels gave the
/// channel Edit. Both drop to Comment. A channel the creator later shared a call
/// to (other), user grants, the owner, and other entities keep their level.
#[sqlx::test(migrations = false)]
async fn migration_downgrades_only_a_calls_own_channel_grant(
    pool: Pool<Postgres>,
) -> anyhow::Result<()> {
    sqlx::raw_sql(EMPTY_PUBLIC_SCHEMA).execute(&pool).await?;
    sqlx::raw_sql(
        r#"
        CREATE TABLE calls (id UUID PRIMARY KEY, channel_id UUID, share_permission_id TEXT NOT NULL);
        CREATE TABLE call_records (id UUID PRIMARY KEY, channel_id UUID, share_permission_id TEXT NOT NULL);
        CREATE TABLE entity_access (
            entity_id UUID NOT NULL,
            entity_type TEXT NOT NULL,
            source_id TEXT NOT NULL,
            source_type TEXT NOT NULL,
            access_level TEXT NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT '2024-01-01'
        );
        CREATE TABLE "ChannelSharePermission" (
            channel_id TEXT NOT NULL,
            share_permission_id TEXT NOT NULL,
            access_level TEXT NOT NULL
        );

        INSERT INTO calls VALUES
            ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000aaaa', 'sp1'),
            ('00000000-0000-0000-0000-0000000000c3', NULL, 'sp3');
        INSERT INTO call_records VALUES
            ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-00000000bbbb', 'sp2');

        INSERT INTO entity_access (entity_id, entity_type, source_id, source_type, access_level) VALUES
            ('00000000-0000-0000-0000-0000000000c1', 'call', '00000000-0000-0000-0000-00000000aaaa', 'channel', 'edit'),
            ('00000000-0000-0000-0000-0000000000c1', 'call', 'macro|creator', 'user', 'owner'),
            ('00000000-0000-0000-0000-0000000000c1', 'call', 'macro|helper', 'user', 'edit'),
            ('00000000-0000-0000-0000-0000000000c2', 'call', '00000000-0000-0000-0000-00000000bbbb', 'channel', 'edit'),
            ('00000000-0000-0000-0000-0000000000c2', 'call', '00000000-0000-0000-0000-00000000cccc', 'channel', 'edit'),
            ('00000000-0000-0000-0000-0000000000d1', 'document', '00000000-0000-0000-0000-00000000aaaa', 'channel', 'edit');

        INSERT INTO "ChannelSharePermission" VALUES
            ('00000000-0000-0000-0000-00000000aaaa', 'sp1', 'edit'),
            ('00000000-0000-0000-0000-00000000bbbb', 'sp2', 'edit'),
            ('00000000-0000-0000-0000-00000000cccc', 'sp2', 'edit'),
            ('00000000-0000-0000-0000-00000000aaaa', 'doc-sp', 'edit');
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::raw_sql(MIGRATION).execute(&pool).await?;

    let grants = sqlx::query_as::<_, (String, String, String, bool)>(
        r#"
        SELECT entity_id::text, source_id, access_level, updated_at > '2024-01-01'
        FROM entity_access
        ORDER BY entity_id, source_id
        "#,
    )
    .fetch_all(&pool)
    .await?;
    let grant = |entity: &str, source: &str, level: &str, touched: bool| {
        (
            format!("00000000-0000-0000-0000-{entity}"),
            source.to_owned(),
            level.to_owned(),
            touched,
        )
    };
    assert_eq!(
        grants,
        vec![
            grant("0000000000c1", "00000000-0000-0000-0000-00000000aaaa", "comment", true),
            grant("0000000000c1", "macro|creator", "owner", false),
            grant("0000000000c1", "macro|helper", "edit", false),
            grant("0000000000c2", "00000000-0000-0000-0000-00000000bbbb", "comment", true),
            grant("0000000000c2", "00000000-0000-0000-0000-00000000cccc", "edit", false),
            grant("0000000000d1", "00000000-0000-0000-0000-00000000aaaa", "edit", false),
        ]
    );

    let channel_grants = sqlx::query_as::<_, (String, String, String)>(
        r#"
        SELECT share_permission_id, channel_id, access_level
        FROM "ChannelSharePermission"
        ORDER BY share_permission_id, channel_id
        "#,
    )
    .fetch_all(&pool)
    .await?;
    let channel = |permission: &str, channel: &str, level: &str| {
        (
            permission.to_owned(),
            format!("00000000-0000-0000-0000-{channel}"),
            level.to_owned(),
        )
    };
    assert_eq!(
        channel_grants,
        vec![
            channel("doc-sp", "00000000aaaa", "edit"),
            channel("sp1", "00000000aaaa", "comment"),
            channel("sp2", "00000000bbbb", "comment"),
            channel("sp2", "00000000cccc", "edit"),
        ]
    );
    Ok(())
}
