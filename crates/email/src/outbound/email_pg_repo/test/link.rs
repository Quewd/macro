use super::*;
use crate::domain::{models::EmailBackfillStatus, ports::EmailUserRepo};

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../../fixtures", scripts("email_message"))
)]
async fn test_link_by_fusionauth_and_quewd_id_found(pool: Pool<Postgres>) -> anyhow::Result<()> {
    let repo = EmailPgRepo::new(pool);

    let macro_id = QuewdUserIdStr::parse_from_str("macro|user1@test.example.com")?;
    let link = repo
        .link_by_fusionauth_and_quewd_id("fa-user-1", macro_id, UserProvider::Gmail)
        .await?;

    assert!(link.is_some(), "Link should exist");
    let link = link.unwrap();
    assert_eq!(
        link.id,
        Uuid::parse_str("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")?
    );
    assert_eq!(link.fusionauth_user_id, "fa-user-1");
    assert_eq!(link.provider, UserProvider::Gmail);
    assert!(link.is_sync_active);

    Ok(())
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../../fixtures", scripts("email_message"))
)]
async fn test_link_by_fusionauth_and_quewd_id_wrong_fusionauth(
    pool: Pool<Postgres>,
) -> anyhow::Result<()> {
    let repo = EmailPgRepo::new(pool);

    let macro_id = QuewdUserIdStr::parse_from_str("macro|user1@test.example.com")?;
    let link = repo
        .link_by_fusionauth_and_quewd_id("nonexistent-fa-user", macro_id, UserProvider::Gmail)
        .await?;

    assert!(
        link.is_none(),
        "Wrong fusionauth_user_id should return None"
    );

    Ok(())
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../../fixtures", scripts("email_message"))
)]
async fn test_link_by_fusionauth_and_quewd_id_wrong_quewd_id(
    pool: Pool<Postgres>,
) -> anyhow::Result<()> {
    let repo = EmailPgRepo::new(pool);

    let macro_id = QuewdUserIdStr::parse_from_str("macro|other@test.example.com")?;
    let link = repo
        .link_by_fusionauth_and_quewd_id("fa-user-1", macro_id, UserProvider::Gmail)
        .await?;

    assert!(link.is_none(), "Wrong macro_id should return None");

    Ok(())
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn test_inboxes_for_quewd_id_includes_own_and_delegated(
    pool: Pool<Postgres>,
) -> anyhow::Result<()> {
    // macro_user_links FK-references "User" (which FK-references macro_user), so
    // the delegating and delegated accounts must exist as real users.
    sqlx::query(
        r#"
        INSERT INTO "macro_user" (id, username, email, stripe_customer_id) VALUES
            ('c1000000-0000-0000-0000-000000000001', 'alice', 'alice@test.example.com', 'stripe_alice'),
            ('c2000000-0000-0000-0000-000000000002', 'shared', 'shared@test.example.com', 'stripe_shared')
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"
        INSERT INTO "User" (id, email, name, macro_user_id) VALUES
            ('macro|alice@test.example.com', 'alice@test.example.com', 'Alice', 'c1000000-0000-0000-0000-000000000001'),
            ('macro|shared@test.example.com', 'shared@test.example.com', 'Shared Inbox', 'c2000000-0000-0000-0000-000000000002')
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"
        INSERT INTO email_links (id, macro_id, fusionauth_user_id, email_address, provider, is_sync_active, created_at, updated_at) VALUES
            ('a1000000-0000-0000-0000-000000000001'::uuid, 'macro|alice@test.example.com', 'fa-alice', 'alice@test.example.com', 'GMAIL', true, NOW() - INTERVAL '2 hours', NOW()),
            ('a2000000-0000-0000-0000-000000000002'::uuid, 'macro|alice@test.example.com', 'fa-alice', 'alice.work@test.example.com', 'GMAIL', true, NOW() - INTERVAL '1 hour', NOW()),
            ('5e000000-0000-0000-0000-000000000003'::uuid, 'macro|shared@test.example.com', 'fa-shared', 'shared@test.example.com', 'GMAIL', true, NOW(), NOW()),
            ('5f000000-0000-0000-0000-000000000005'::uuid, 'macro|shared@test.example.com', 'fa-shared', 'shared.other@test.example.com', 'GMAIL', true, NOW(), NOW()),
            ('b0000000-0000-0000-0000-000000000004'::uuid, 'macro|bob@test.example.com', 'fa-bob', 'bob@test.example.com', 'GMAIL', true, NOW(), NOW())
        "#,
    )
    .execute(&pool)
    .await?;

    // alice is the primary; only shared@'s first inbox is delegated to her.
    // bob is unrelated.
    sqlx::query(
        r#"
        INSERT INTO macro_user_links (primary_macro_id, child_macro_id, link_id) VALUES
            ('macro|alice@test.example.com', 'macro|shared@test.example.com', '5e000000-0000-0000-0000-000000000003'::uuid)
        "#,
    )
    .execute(&pool)
    .await?;

    let repo = EmailPgRepo::new(pool);
    let macro_id = QuewdUserIdStr::parse_from_str("macro|alice@test.example.com")?;
    let links = repo.inboxes_for_quewd_id(macro_id.clone()).await?;

    let emails: std::collections::HashSet<&str> =
        links.iter().map(|l| l.email_address.0.as_ref()).collect();

    assert_eq!(
        links.len(),
        3,
        "alice's two own inboxes plus the one delegated inbox"
    );
    assert!(emails.contains("alice@test.example.com"));
    assert!(emails.contains("alice.work@test.example.com"));
    assert!(
        emails.contains("shared@test.example.com"),
        "delegated inbox must be included"
    );
    assert!(
        !emails.contains("shared.other@test.example.com"),
        "child's inbox outside the link-scoped grant must be excluded"
    );
    assert!(
        !emails.contains("bob@test.example.com"),
        "unrelated inbox must be excluded"
    );

    let detailed_emails = repo
        .user_inbox_details(macro_id.clone())
        .await?
        .into_iter()
        .map(|inbox| inbox.email_address.0.as_ref().to_owned())
        .collect::<std::collections::HashSet<_>>();
    assert_eq!(
        detailed_emails,
        emails.into_iter().map(str::to_owned).collect(),
        "enriched inbox details must preserve owned and delegated scoping"
    );

    // Asked about some ids, it keeps those in the same set, without listing it.
    let own = Uuid::parse_str("a1000000-0000-0000-0000-000000000001")?;
    let delegated = Uuid::parse_str("5e000000-0000-0000-0000-000000000003")?;
    let asked = [
        own,
        delegated,
        Uuid::parse_str("5f000000-0000-0000-0000-000000000005")?, // the child's, not delegated
        Uuid::parse_str("b0000000-0000-0000-0000-000000000004")?, // unrelated
        Uuid::parse_str("d0000000-0000-0000-0000-00000000000d")?, // no such inbox
    ];
    let among: std::collections::HashSet<Uuid> = repo
        .inbox_ids_among(macro_id.clone(), &asked)
        .await?
        .into_iter()
        .collect();
    assert_eq!(among, [own, delegated].into_iter().collect());
    assert!(repo.inbox_ids_among(macro_id, &[]).await?.is_empty());

    Ok(())
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../../fixtures", scripts("email_message"))
)]
async fn user_inbox_details_maps_enriched_owned_inbox(pool: Pool<Postgres>) -> anyhow::Result<()> {
    let link_id = Uuid::parse_str("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")?;
    sqlx::query!(
        r#"
        UPDATE email_links
        SET needs_reauth = TRUE
        WHERE id = $1
        "#,
        link_id
    )
    .execute(&pool)
    .await?;
    sqlx::query!(
        r#"
        INSERT INTO email_settings (link_id, signature_on_replies_forwards, signature)
        VALUES ($1, TRUE, '<p>Regards</p>')
        "#,
        link_id
    )
    .execute(&pool)
    .await?;
    sqlx::query!(
        r#"
        INSERT INTO email_backfill_jobs (id, link_id, fusionauth_user_id, status)
        VALUES ($1, $2, 'fa-user-1', 'InProgress')
        "#,
        Uuid::from_u128(901),
        link_id
    )
    .execute(&pool)
    .await?;
    sqlx::query!(
        r#"
        INSERT INTO email_contacts (id, link_id, email_address, sfs_photo_url)
        VALUES ($1, $2, 'USER1@test.com', 'https://example.com/inbox.png')
        "#,
        Uuid::from_u128(902),
        link_id
    )
    .execute(&pool)
    .await?;

    let details = EmailPgRepo::new(pool)
        .user_inbox_details(QuewdUserIdStr::parse_from_str("macro|user1@test.example.com")?)
        .await?;

    assert_eq!(details.len(), 1);
    let inbox = &details[0];
    assert_eq!(inbox.id, link_id);
    assert_eq!(inbox.email_address.0.as_ref(), "user1@test.example.com");
    assert_eq!(inbox.provider, UserProvider::Gmail);
    assert!(inbox.is_sync_active);
    assert!(inbox.needs_reauth);
    assert!(inbox.is_primary);
    assert_eq!(
        inbox.latest_backfill_status,
        Some(EmailBackfillStatus::InProgress)
    );
    assert!(inbox.settings.signature_on_replies_forwards);
    assert_eq!(inbox.settings.signature.as_deref(), Some("<p>Regards</p>"));
    assert_eq!(
        inbox.photo_url.as_deref(),
        Some("https://example.com/inbox.png")
    );
    assert!(inbox.needs_calendar_permission);
    assert!(!inbox.calendar_disabled);
    assert!(!inbox.has_calendar_data);
    Ok(())
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../../fixtures", scripts("email_message"))
)]
async fn user_inbox_details_reports_the_calendar_grant(pool: Pool<Postgres>) -> anyhow::Result<()> {
    let link_id = Uuid::parse_str("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")?;
    let scopes = calendar_events::domain::models::GOOGLE_CALENDAR_SCOPES.map(str::to_owned);
    sqlx::query!(
        r#"
        INSERT INTO email_link_google_scopes (link_id, granted_scopes, calendar_disabled_at)
        VALUES ($1, $2, now())
        "#,
        link_id,
        &scopes,
    )
    .execute(&pool)
    .await?;

    let details = EmailPgRepo::new(pool)
        .user_inbox_details(QuewdUserIdStr::parse_from_str("macro|user1@test.example.com")?)
        .await?;

    let inbox = &details[0];
    assert!(!inbox.needs_calendar_permission);
    assert!(inbox.calendar_disabled);
    assert!(!inbox.has_calendar_data);
    Ok(())
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../../fixtures", scripts("email_message"))
)]
async fn test_link_by_fusionauth_email_provider_found(pool: Pool<Postgres>) -> anyhow::Result<()> {
    let repo = EmailPgRepo::new(pool);

    let link = repo
        .link_by_fusionauth_email_provider("fa-user-1", "user1@test.example.com", UserProvider::Gmail)
        .await?;

    assert!(link.is_some(), "Link should exist for the fixture row");
    let link = link.unwrap();
    assert_eq!(link.fusionauth_user_id, "fa-user-1");
    assert_eq!(link.email_address.0.as_ref(), "user1@test.example.com");
    assert_eq!(link.provider, UserProvider::Gmail);

    Ok(())
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../../fixtures", scripts("email_message"))
)]
async fn test_link_by_fusionauth_email_provider_wrong_email(
    pool: Pool<Postgres>,
) -> anyhow::Result<()> {
    let repo = EmailPgRepo::new(pool);

    let link = repo
        .link_by_fusionauth_email_provider("fa-user-1", "unknown@test.com", UserProvider::Gmail)
        .await?;

    assert!(link.is_none(), "Wrong email should return None");

    Ok(())
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../../fixtures", scripts("email_message"))
)]
async fn test_link_by_fusionauth_email_provider_wrong_fusionauth(
    pool: Pool<Postgres>,
) -> anyhow::Result<()> {
    let repo = EmailPgRepo::new(pool);

    let link = repo
        .link_by_fusionauth_email_provider(
            "nonexistent-fa-user",
            "user1@test.example.com",
            UserProvider::Gmail,
        )
        .await?;

    assert!(
        link.is_none(),
        "Wrong fusionauth_user_id should return None"
    );

    Ok(())
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn test_owned_link_for_thread_resolves_own_and_delegated(
    pool: Pool<Postgres>,
) -> anyhow::Result<()> {
    // macro_user_links FK-references "User" (which FK-references macro_user).
    sqlx::query(
        r#"
        INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES
            ('d1000000-0000-0000-0000-000000000001'::uuid, 'child', 'child@test.example.com', 'stripe_child'),
            ('d2000000-0000-0000-0000-000000000002'::uuid, 'primary', 'primary@test.example.com', 'stripe_primary'),
            ('d3000000-0000-0000-0000-000000000003'::uuid, 'stranger', 'stranger@test.example.com', 'stripe_stranger')
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"
        INSERT INTO "User" (id, email, macro_user_id) VALUES
            ('macro|child@test.example.com', 'child@test.example.com', 'd1000000-0000-0000-0000-000000000001'::uuid),
            ('macro|primary@test.example.com', 'primary@test.example.com', 'd2000000-0000-0000-0000-000000000002'::uuid),
            ('macro|stranger@test.example.com', 'stranger@test.example.com', 'd3000000-0000-0000-0000-000000000003'::uuid)
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"
        INSERT INTO email_links (id, macro_id, fusionauth_user_id, email_address, provider, is_sync_active, created_at, updated_at) VALUES
            ('c0000000-0000-0000-0000-000000000001'::uuid, 'macro|child@test.example.com', 'fa-child', 'child@test.example.com', 'GMAIL', true, NOW(), NOW())
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"INSERT INTO email_threads (id, link_id)
           VALUES ('c0000000-0000-0000-0000-0000000000ff'::uuid, 'c0000000-0000-0000-0000-000000000001'::uuid)"#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"INSERT INTO macro_user_links (primary_macro_id, child_macro_id, link_id)
           VALUES ('macro|primary@test.example.com', 'macro|child@test.example.com', 'c0000000-0000-0000-0000-000000000001'::uuid)"#,
    )
    .execute(&pool)
    .await?;

    let repo = EmailPgRepo::new(pool);
    let thread_id = Uuid::parse_str("c0000000-0000-0000-0000-0000000000ff")?;
    let link_id = Uuid::parse_str("c0000000-0000-0000-0000-000000000001")?;

    // delegate resolves the shared inbox
    let delegated = repo
        .owned_link_for_thread(
            thread_id,
            QuewdUserIdStr::parse_from_str("macro|primary@test.example.com")?,
        )
        .await?;
    assert_eq!(delegated.map(|l| l.id), Some(link_id));

    // owner resolves their own inbox
    let owned = repo
        .owned_link_for_thread(
            thread_id,
            QuewdUserIdStr::parse_from_str("macro|child@test.example.com")?,
        )
        .await?;
    assert_eq!(owned.map(|l| l.id), Some(link_id));

    // an unrelated but real user resolves nothing
    let none = repo
        .owned_link_for_thread(
            thread_id,
            QuewdUserIdStr::parse_from_str("macro|stranger@test.example.com")?,
        )
        .await?;
    assert!(none.is_none());

    Ok(())
}
