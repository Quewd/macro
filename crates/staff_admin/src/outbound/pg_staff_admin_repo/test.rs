use quewd_db_migrator::MACRO_DB_MIGRATIONS;
use sqlx::PgPool;

use super::{PgStaffAdminRepo, like_pattern};
use crate::domain::ports::StaffAdminRepo;

const SEED: &str = r#"
INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES
  ('a1111111-1111-1111-1111-111111111111', 'boss@quewd.com', 'boss@quewd.com', 'cus_a'),
  ('a2222222-2222-2222-2222-222222222222', 'ada_x@example.com', 'ada_x@example.com', 'cus_b');
INSERT INTO "User" (id, email, name, macro_user_id, "createdAt") VALUES
  ('macro|boss@quewd.com', 'boss@quewd.com', 'Boss', 'a1111111-1111-1111-1111-111111111111', now() - interval '2 days'),
  ('macro|ada_x@example.com', 'ada_x@example.com', 'Ada', 'a2222222-2222-2222-2222-222222222222', now() - interval '1 day');
INSERT INTO "Permission" (id, description) VALUES ('write:admin_panel', 'admin')
  ON CONFLICT DO NOTHING;
INSERT INTO "Role" (id, description) VALUES ('staff_admin_test_role', 'test') ON CONFLICT DO NOTHING;
INSERT INTO "RolesOnPermissions" ("permissionId", "roleId") VALUES ('write:admin_panel', 'staff_admin_test_role')
  ON CONFLICT DO NOTHING;
INSERT INTO "RolesOnUsers" ("userId", "roleId") VALUES ('macro|boss@quewd.com', 'staff_admin_test_role');
INSERT INTO user_last_seen (user_id, seen_at) VALUES ('macro|ada_x@example.com', now());
INSERT INTO ai_usage (id, feature, user_id, model, input_tokens, output_tokens, total, created_at) VALUES
  ('0193a000-0000-7000-8000-000000000001', 'chat', 'macro|ada_x@example.com', 'm', 100, 10, 0.5, now()),
  ('0193a000-0000-7000-8000-000000000002', 'chat', 'macro|ada_x@example.com', 'm', 50, 5, 0.25, now()),
  ('0193a000-0000-7000-8000-000000000003', 'chat', 'macro|boss@quewd.com', 'm', 1, 1, 9.0, now() - interval '40 days');
INSERT INTO paypal_subscription (id, user_id, plan_id, status, payer) VALUES
  ('I-ADA1', 'macro|ada_x@example.com', 'P-PLAN1', 'ACTIVE', 'a2222222-2222-2222-2222-222222222222');
"#;

async fn seeded(pool: PgPool) -> PgStaffAdminRepo {
    sqlx::raw_sql(SEED).execute(&pool).await.unwrap();
    PgStaffAdminRepo::new(pool)
}

#[test]
fn like_pattern_escapes_wildcards() {
    assert_eq!(like_pattern("a_b%c"), "%a\\_b\\%c%");
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn only_role_holders_have_the_admin_permission(pool: PgPool) {
    let repo = seeded(pool).await;
    assert!(
        repo.has_permission("macro|boss@quewd.com", "write:admin_panel")
            .await
            .unwrap()
    );
    assert!(
        !repo
            .has_permission("macro|ada_x@example.com", "write:admin_panel")
            .await
            .unwrap()
    );
    assert!(
        !repo
            .has_permission("macro|nobody@x.com", "write:admin_panel")
            .await
            .unwrap()
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn lists_and_searches_users(pool: PgPool) {
    let repo = seeded(pool).await;

    let all = repo.list_users(None, 10).await.unwrap();
    let ids: Vec<_> = all.iter().map(|u| u.id.as_str()).collect();
    assert_eq!(ids, ["macro|ada_x@example.com", "macro|boss@quewd.com"]);
    assert!(all[0].last_seen_at.is_some());
    assert_eq!(all[1].roles, ["staff_admin_test_role"]);
    assert_eq!(all[0].quota.as_ref().map(|q| q.documents), Some(0));

    // `_` is literal, not a single-character wildcard.
    let hits = repo.list_users(Some("ada_x"), 10).await.unwrap();
    assert_eq!(hits.len(), 1);
    assert!(repo.list_users(Some("ada_y"), 10).await.unwrap().is_empty());
    assert_eq!(repo.list_users(None, 1).await.unwrap().len(), 1);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn sums_ai_usage_inside_the_window(pool: PgPool) {
    let repo = seeded(pool).await;

    let usage = repo.ai_usage(30, 10).await.unwrap();
    assert_eq!(usage.len(), 1);
    assert_eq!(usage[0].user_id, "macro|ada_x@example.com");
    assert_eq!(usage[0].completions, 2);
    assert_eq!(usage[0].input_tokens, 150);
    assert!((usage[0].cost_usd - 0.75).abs() < 1e-6);

    assert_eq!(
        repo.ai_usage(60, 10).await.unwrap()[0].user_id,
        "macro|boss@quewd.com"
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn lists_paypal_subscriptions(pool: PgPool) {
    let repo = seeded(pool).await;
    let subs = repo.paypal_subscriptions(10).await.unwrap();
    assert_eq!(subs.len(), 1);
    assert_eq!(subs[0].email.as_deref(), Some("ada_x@example.com"));
    assert_eq!(subs[0].status, "ACTIVE");
}
