//! Tests for the pgpool implementation for roles and permissions

use super::*;
use quewd_db_migrator::QUEWD_DB_MIGRATIONS;
use sqlx::{Pool, Postgres};

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("users"))
)]
async fn test_add_roles_to_user(pool: Pool<Postgres>) -> anyhow::Result<()> {
    let quewd_db = QuewdDB::new(pool);

    let roles = vec!["professional_subscriber".to_string()];

    quewd_db
        .add_roles_to_user(
            &QuewdUserIdStr::parse_from_str("macro|user2@user.example.com")?,
            &roles,
        )
        .await?;

    let permissions = quewd_db
        .get_user_permissions(&QuewdUserIdStr::parse_from_str("macro|user2@user.example.com")?)
        .await?;

    let permissions = permissions
        .into_iter()
        .map(|p| p.id.to_string())
        .collect::<Vec<String>>();

    assert_eq!(permissions.len(), 3);
    assert!(permissions.contains(&"read:professional_features".to_string()));

    // add role to user that already has role
    quewd_db
        .add_roles_to_user(
            &QuewdUserIdStr::parse_from_str("macro|user@user.example.com")?,
            &roles,
        )
        .await?;

    let permissions = quewd_db
        .get_user_permissions(&QuewdUserIdStr::parse_from_str("macro|user@user.example.com")?)
        .await?;

    let permissions = permissions
        .into_iter()
        .map(|p| p.id.to_string())
        .collect::<Vec<String>>();

    assert_eq!(permissions.len(), 3);

    // add role to user that doesn't exist
    let err = quewd_db
        .add_roles_to_user(
            &QuewdUserIdStr::parse_from_str("macro|user3@user.example.com")?,
            &roles,
        )
        .await
        .err()
        .unwrap();

    assert!(err.to_string().contains("insert or update on table \"RolesOnUsers\" violates foreign key constraint \"RolesOnUsers_userId_fkey\""));

    Ok(())
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("users"))
)]
async fn test_remove_roles_from_user(pool: Pool<Postgres>) -> anyhow::Result<()> {
    let quewd_db = QuewdDB::new(pool);

    let roles = vec!["professional_subscriber".to_string()];

    // Remove role
    quewd_db
        .remove_roles_from_user(
            &QuewdUserIdStr::parse_from_str("macro|user@user.example.com")?,
            &roles,
        )
        .await?;

    let permissions = quewd_db
        .get_user_permissions(&QuewdUserIdStr::parse_from_str("macro|user@user.example.com")?)
        .await?;

    let permissions = permissions
        .into_iter()
        .map(|p| p.id.to_string())
        .collect::<Vec<String>>();

    assert_eq!(permissions.len(), 2);
    assert!(permissions.contains(&"read:professional_features".to_string()));

    // Remove role that doesn't exist
    quewd_db
        .remove_roles_from_user(
            &QuewdUserIdStr::parse_from_str("macro|user2@user.example.com")?,
            &roles,
        )
        .await?;

    let permissions = quewd_db
        .get_user_permissions(&QuewdUserIdStr::parse_from_str("macro|user2@user.example.com")?)
        .await?;

    let permissions = permissions
        .into_iter()
        .map(|p| p.id.to_string())
        .collect::<Vec<String>>();

    assert_eq!(permissions.len(), 2);
    assert!(permissions.contains(&"read:professional_features".to_string()));

    Ok(())
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("users"))
)]
async fn test_get_user_roles(pool: Pool<Postgres>) -> anyhow::Result<()> {
    let quewd_db = QuewdDB::new(pool);

    // user@user.example.com has professional_subscriber and corporate
    let roles = UserRolesAndPermissionsRepository::get_user_roles(
        &quewd_db,
        &QuewdUserIdStr::parse_from_str("macro|user@user.example.com")?,
    )
    .await?;

    assert_eq!(roles.len(), 2);
    assert!(roles.contains(&RoleId::ProfessionalSubscriber));
    assert!(roles.contains(&RoleId::Corporate));

    // user2@user.example.com has only corporate
    let roles = UserRolesAndPermissionsRepository::get_user_roles(
        &quewd_db,
        &QuewdUserIdStr::parse_from_str("macro|user2@user.example.com")?,
    )
    .await?;

    assert_eq!(roles.len(), 1);
    assert!(roles.contains(&RoleId::Corporate));

    // user that doesn't exist returns empty set
    let roles = UserRolesAndPermissionsRepository::get_user_roles(
        &quewd_db,
        &QuewdUserIdStr::parse_from_str("macro|user3@user.example.com")?,
    )
    .await?;

    assert!(roles.is_empty());

    Ok(())
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("users"))
)]
async fn test_get_user_roles_after_add_and_remove(pool: Pool<Postgres>) -> anyhow::Result<()> {
    let quewd_db = QuewdDB::new(pool);

    // Add a role and verify it shows up
    quewd_db
        .add_roles_to_user(
            &QuewdUserIdStr::parse_from_str("macro|user2@user.example.com")?,
            &["self_serve".to_string()],
        )
        .await?;

    let roles = UserRolesAndPermissionsRepository::get_user_roles(
        &quewd_db,
        &QuewdUserIdStr::parse_from_str("macro|user2@user.example.com")?,
    )
    .await?;

    assert_eq!(roles.len(), 2);
    assert!(roles.contains(&RoleId::Corporate));
    assert!(roles.contains(&RoleId::SelfServe));

    // Remove the role and verify it's gone
    quewd_db
        .remove_roles_from_user(
            &QuewdUserIdStr::parse_from_str("macro|user2@user.example.com")?,
            &["self_serve".to_string()],
        )
        .await?;

    let roles = UserRolesAndPermissionsRepository::get_user_roles(
        &quewd_db,
        &QuewdUserIdStr::parse_from_str("macro|user2@user.example.com")?,
    )
    .await?;

    assert_eq!(roles.len(), 1);
    assert!(roles.contains(&RoleId::Corporate));

    Ok(())
}
