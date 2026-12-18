use quewd_db_migrator::MACRO_DB_MIGRATIONS;

use super::*;

const EMAIL: &str = "icloud-test@example.com";

async fn owner(db: &PgPool) -> Uuid {
    let id = quewd_uuid::generate_uuid_v7();
    sqlx::query!("INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES ($1, 'icloud-tester', 'icloud-owner@example.com', 'cus_icloud_test')", id)
        .execute(db).await.unwrap();
    id
}

fn envelope(seed: u8) -> EncryptedMicrosoftToken {
    EncryptedMicrosoftToken {
        refresh_token_ciphertext: vec![seed; 32],
        encrypted_data_key: vec![seed; 32],
        nonce: vec![seed; 12],
        encryption_version: 1,
        kms_key_id: "test-key".into(),
    }
}

async fn link(db: &PgPool, owner: Uuid, grant: &CompletedIcloudGrant) -> Uuid {
    let link = quewd_uuid::generate_uuid_v7();
    sqlx::query!("INSERT INTO email_links(id,macro_id,fusionauth_user_id,email_address,provider,grant_id,grant_generation) VALUES ($1,'macro|icloud-test@example.com',$2,$3,'ICLOUD',$4,$5)",
        link, owner.to_string(), EMAIL, grant.grant_id, grant.generation)
        .execute(db).await.unwrap();
    // The email service consumes the attempt when it creates the link.
    sqlx::query!(
        "DELETE FROM in_progress_user_link WHERE macro_user_id = $1",
        owner
    )
    .execute(db)
    .await
    .unwrap();
    link
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_stored_password_binds_to_its_attempt_then_to_its_link(db: PgPool) {
    let repo = PgIcloudGrants::new(db.clone());
    let owner = owner(&db).await;
    let attempt = quewd_uuid::generate_uuid_v7();
    let grant_id = quewd_uuid::generate_uuid_v7();
    repo.store(owner, EMAIL, attempt, grant_id, &envelope(1))
        .await
        .unwrap();

    assert!(matches!(
        repo.completed_grant(attempt, quewd_uuid::generate_uuid_v7())
            .await,
        Err(IcloudAuthError::InvalidAttempt)
    ));
    let grant = repo.completed_grant(attempt, owner).await.unwrap();
    assert_eq!(
        grant,
        CompletedIcloudGrant {
            grant_id,
            generation: 1,
            owner,
            email: EMAIL.into()
        }
    );

    let link = link(&db, owner, &grant).await;
    let stored = repo.active_grant(link, 1, 1).await.unwrap();
    assert_eq!((stored.owner, stored.email.as_str()), (owner, EMAIL));
    assert_eq!(stored.envelope.refresh_token_ciphertext, vec![1; 32]);
    assert!(matches!(
        repo.active_grant(link, 1, 2).await,
        Err(IcloudAuthError::ReauthorizationRequired)
    ));
    assert!(matches!(
        repo.active_grant(link, 2, 1).await,
        Err(IcloudAuthError::ReauthorizationRequired)
    ));
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn reconnecting_adds_a_version_and_drops_only_unusable_ones(db: PgPool) {
    let repo = PgIcloudGrants::new(db.clone());
    let owner = owner(&db).await;
    // Version 1 becomes the link's.
    let first = quewd_uuid::generate_uuid_v7();
    repo.store(
        owner,
        EMAIL,
        first,
        quewd_uuid::generate_uuid_v7(),
        &envelope(1),
    )
    .await
    .unwrap();
    let bound = repo.completed_grant(first, owner).await.unwrap();
    let link = link(&db, owner, &bound).await;
    // Version 2's attempt is abandoned: a new attempt releases it.
    repo.store(
        owner,
        EMAIL,
        quewd_uuid::generate_uuid_v7(),
        quewd_uuid::generate_uuid_v7(),
        &envelope(2),
    )
    .await
    .unwrap();
    let third = quewd_uuid::generate_uuid_v7();
    repo.store(
        owner,
        EMAIL,
        third,
        quewd_uuid::generate_uuid_v7(),
        &envelope(3),
    )
    .await
    .unwrap();

    let generations = sqlx::query_scalar!(
        "SELECT generation FROM icloud_app_password_grants WHERE fusionauth_user_id = $1 ORDER BY generation",
        owner.to_string()
    )
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(generations, vec![1, 3]);
    assert_eq!(
        repo.completed_grant(third, owner).await.unwrap().generation,
        3
    );
    assert!(repo.active_grant(link, 1, 1).await.is_ok());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_reconnect_is_recognized_by_address(db: PgPool) {
    let repo = PgIcloudGrants::new(db.clone());
    let owner = owner(&db).await;
    sqlx::query!(r#"INSERT INTO "User" (id, email, macro_user_id) VALUES ('macro|icloud-test@example.com', 'icloud-owner@example.com', $1)"#, owner)
        .execute(&db).await.unwrap();
    assert!(
        !repo
            .connection_facts(owner, EMAIL)
            .await
            .unwrap()
            .reconnecting
    );
    let attempt = quewd_uuid::generate_uuid_v7();
    repo.store(
        owner,
        EMAIL,
        attempt,
        quewd_uuid::generate_uuid_v7(),
        &envelope(1),
    )
    .await
    .unwrap();
    let grant = repo.completed_grant(attempt, owner).await.unwrap();
    link(&db, owner, &grant).await;
    let facts = repo.connection_facts(owner, EMAIL).await.unwrap();
    assert!(facts.reconnecting);
    assert_eq!(facts.accessible_inboxes, 1);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_released_password_is_deleted_only_once_no_active_link_binds_it(db: PgPool) {
    let repo = PgIcloudGrants::new(db.clone());
    let owner = owner(&db).await;
    let attempt = quewd_uuid::generate_uuid_v7();
    repo.store(
        owner,
        EMAIL,
        attempt,
        quewd_uuid::generate_uuid_v7(),
        &envelope(1),
    )
    .await
    .unwrap();
    let grant = repo.completed_grant(attempt, owner).await.unwrap();
    let link = link(&db, owner, &grant).await;
    let stored = || async {
        sqlx::query_scalar!(
            r#"SELECT count(*) AS "count!" FROM icloud_app_password_grants WHERE grant_id = $1"#,
            grant.grant_id
        )
        .fetch_one(&db)
        .await
        .unwrap()
    };
    // Still bound by the active link: kept.
    repo.revoke(grant.grant_id, grant.generation, &owner.to_string())
        .await
        .unwrap();
    assert_eq!(stored().await, 1);
    sqlx::query!(
        "UPDATE email_links SET is_sync_active = false WHERE id = $1",
        link
    )
    .execute(&db)
    .await
    .unwrap();
    // Another owner's request deletes nothing.
    repo.revoke(grant.grant_id, grant.generation, "someone-else")
        .await
        .unwrap();
    assert_eq!(stored().await, 1);
    repo.revoke(grant.grant_id, grant.generation, &owner.to_string())
        .await
        .unwrap();
    assert_eq!(stored().await, 0);
    // Repeating it is harmless.
    repo.revoke(grant.grant_id, grant.generation, &owner.to_string())
        .await
        .unwrap();
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn two_addresses_connected_moments_apart_both_finish(db: PgPool) {
    let repo = PgIcloudGrants::new(db.clone());
    let owner = owner(&db).await;
    let first = quewd_uuid::generate_uuid_v7();
    let second = quewd_uuid::generate_uuid_v7();
    let other = "icloud-second@example.com";
    repo.store(
        owner,
        EMAIL,
        first,
        quewd_uuid::generate_uuid_v7(),
        &envelope(1),
    )
    .await
    .unwrap();
    repo.store(
        owner,
        other,
        second,
        quewd_uuid::generate_uuid_v7(),
        &envelope(2),
    )
    .await
    .unwrap();

    // The second address's attempt does not cancel the first one.
    assert_eq!(
        repo.completed_grant(first, owner).await.unwrap().email,
        EMAIL
    );
    assert_eq!(
        repo.completed_grant(second, owner).await.unwrap().email,
        other
    );

    // A retry of the same address replaces its own earlier attempt.
    let retry = quewd_uuid::generate_uuid_v7();
    repo.store(
        owner,
        EMAIL,
        retry,
        quewd_uuid::generate_uuid_v7(),
        &envelope(3),
    )
    .await
    .unwrap();
    assert!(matches!(
        repo.completed_grant(first, owner).await,
        Err(IcloudAuthError::InvalidAttempt)
    ));
    assert_eq!(
        repo.completed_grant(retry, owner).await.unwrap().email,
        EMAIL
    );
    assert_eq!(
        repo.completed_grant(second, owner).await.unwrap().email,
        other
    );
}
