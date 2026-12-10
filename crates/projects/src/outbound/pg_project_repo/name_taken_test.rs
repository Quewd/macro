use quewd_db_migrator::MACRO_DB_MIGRATIONS;
use macro_user_id::user_id::MacroUserIdStr;
use model_owner::Owner;
use models_permissions::share_permission::SharePermissionV2;
use sqlx::PgPool;

use crate::domain::models::CreateProjectArgs;
use crate::domain::ports::ProjectRepo;
use crate::outbound::pg_project_repo::tests::test_repo;

const OWNER: &str = "macro|test@example.com";

fn owner() -> Owner {
    Owner::User(MacroUserIdStr::try_from(OWNER).unwrap())
}

#[sqlx::test(
    migrator = "MACRO_DB_MIGRATIONS",
    fixtures(path = "fixtures", scripts("users", "team"))
)]
async fn name_taken_compares_normalized_names_per_owner_and_parent(pool: PgPool) {
    let repo = test_repo(pool.clone());
    let make = |name: &'static str, parent: Option<String>| {
        let repo = &repo;
        async move {
            repo.create_project(CreateProjectArgs {
                owner: owner(),
                name: name.to_string(),
                parent_id: parent,
                share_permission: SharePermissionV2::new_project_share_permission(None),
                updated_at: None,
            })
            .await
            .unwrap()
            .id
        }
    };
    let acme = make("Acme   Corp ", None).await;
    let child = make("Inner", Some(acme.clone())).await;
    let taken = |parent: Option<String>, name: &'static str, except: Option<String>| {
        let repo = &repo;
        async move {
            repo.project_name_taken(&owner(), parent, name.to_string(), except)
                .await
                .unwrap()
        }
    };

    // case, spacing and edge whitespace do not make a new name
    assert!(taken(None, "acme corp", None).await);
    // the same name under another parent is a different place
    assert!(!taken(Some(acme.clone()), "acme corp", None).await);
    assert!(taken(Some(acme.clone()), "inner", None).await);
    // renaming a folder to its own name is not a clash
    assert!(!taken(None, "acme corp", Some(acme.clone())).await);
    // another owner is unaffected
    let stranger = Owner::User(MacroUserIdStr::try_from("macro|stranger@example.com").unwrap());
    assert!(
        !repo
            .project_name_taken(&stranger, None, "acme corp".to_string(), None)
            .await
            .unwrap()
    );
    // a deleted folder frees its name
    sqlx::query(r#"UPDATE "Project" SET "deletedAt" = NOW() WHERE id = $1"#)
        .bind(&child)
        .execute(&pool)
        .await
        .unwrap();
    assert!(!taken(Some(acme), "inner", None).await);
}
