use quewd_db_migrator::MACRO_DB_MIGRATIONS;
use sqlx::PgPool;

use super::{PgStaffAdminRepo, like_pattern};
use crate::domain::ports::StaffAdminRepo;

const SEED: &str = r#"
INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES
  ('a1111111-1111-1111-1111-111111111111', 'boss@quewd.com', 'boss@quewd.com', 'cus_a'),
  ('a2222222-2222-2222-2222-222222222222', 'ada_x@example.com', 'ada_x@example.com', 'cus_b'),
  ('a3333333-3333-3333-3333-333333333333', 'pro@example.com', 'pro@example.com', 'cus_c');
INSERT INTO "User" (id, email, name, macro_user_id, "createdAt") VALUES
  ('macro|boss@quewd.com', 'boss@quewd.com', 'Boss', 'a1111111-1111-1111-1111-111111111111', now() - interval '2 days'),
  ('macro|ada_x@example.com', 'ada_x@example.com', 'Ada', 'a2222222-2222-2222-2222-222222222222', now() - interval '1 day'),
  ('macro|pro@example.com', 'pro@example.com', NULL, 'a3333333-3333-3333-3333-333333333333', now() - interval '3 days');
UPDATE "User" SET "deactivatedAt" = now() WHERE id = 'macro|pro@example.com';
INSERT INTO "Permission" (id, description) VALUES
  ('write:admin_panel', 'admin'), ('read:professional_features', 'pro')
  ON CONFLICT DO NOTHING;
INSERT INTO "Role" (id, description) VALUES ('super_admin', 'admin'), ('professional_subscriber', 'pro')
  ON CONFLICT DO NOTHING;
INSERT INTO "RolesOnPermissions" ("permissionId", "roleId") VALUES
  ('write:admin_panel', 'super_admin'), ('read:professional_features', 'professional_subscriber')
  ON CONFLICT DO NOTHING;
INSERT INTO "RolesOnUsers" ("userId", "roleId") VALUES
  ('macro|boss@quewd.com', 'super_admin'),
  ('macro|pro@example.com', 'professional_subscriber');
INSERT INTO user_last_seen (user_id, seen_at) VALUES ('macro|ada_x@example.com', now());
INSERT INTO ai_usage (id, feature, user_id, model, input_tokens, output_tokens, total, created_at) VALUES
  ('0193a000-0000-7000-8000-000000000001', 'chat', 'macro|ada_x@example.com', 'm', 100, 10, 0.5, now()),
  ('0193a000-0000-7000-8000-000000000002', 'chat', 'macro|ada_x@example.com', 'm', 50, 5, 0.25, now()),
  ('0193a000-0000-7000-8000-000000000003', 'chat', 'macro|boss@quewd.com', 'm', 1, 1, 9.0, now() - interval '40 days');
INSERT INTO ai_usage (id, feature, user_id, model, input_tokens, output_tokens, total,
                      cache_read_input_tokens, cache_write_input_tokens, created_at) VALUES
  ('0193a000-0000-7000-8000-000000000004', 'chat', 'macro|boss@quewd.com', 'm', 10, 1, NULL, 5, 2, now());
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

    let page = repo.list_users(None, 10).await.unwrap();
    assert_eq!(page.total, 3);
    let all = page.items;
    let ids: Vec<_> = all.iter().map(|u| u.id.as_str()).collect();
    assert_eq!(
        ids,
        [
            "macro|ada_x@example.com",
            "macro|boss@quewd.com",
            "macro|pro@example.com"
        ]
    );
    assert!(all[0].last_seen_at.is_some());
    assert_eq!(all[1].roles, ["super_admin"]);
    assert_eq!(all[0].quota.as_ref().map(|q| q.documents), Some(0));

    // A professional has no free-plan quota; a deactivated person says so.
    assert_eq!(all[2].roles, ["professional_subscriber"]);
    assert!(all[2].quota.is_none());
    assert!(all[2].deactivated_at.is_some());
    assert!(all[0].deactivated_at.is_none());

    // `_` is literal, not a single-character wildcard.
    let hits = repo.list_users(Some("ada_x"), 10).await.unwrap();
    assert_eq!((hits.items.len(), hits.total), (1, 1));
    let none = repo.list_users(Some("ada_y"), 10).await.unwrap();
    assert_eq!((none.items.len(), none.total), (0, 0));

    // The total counts every match, not just the page.
    let first = repo.list_users(None, 1).await.unwrap();
    assert_eq!((first.items.len(), first.total), (1, 3));
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn sums_ai_usage_inside_the_window(pool: PgPool) {
    let repo = seeded(pool).await;

    let report = repo.ai_usage(30, 10).await.unwrap();
    let usage = &report.usage;
    assert_eq!(usage.len(), 2);
    assert_eq!(usage[0].user_id, "macro|ada_x@example.com");
    assert_eq!(usage[0].completions, 2);
    assert_eq!(usage[0].input_tokens, 150);
    assert_eq!(usage[0].unpriced, 0);
    assert!((usage[0].cost_usd - 0.75).abs() < 1e-6);

    // An unpriced call adds no cost but is counted, and cache tokens count as input.
    assert_eq!(usage[1].user_id, "macro|boss@quewd.com");
    assert_eq!(usage[1].unpriced, 1);
    assert_eq!(usage[1].input_tokens, 17);
    assert!(usage[1].cost_usd.abs() < 1e-6);

    // Totals cover everyone in the window, past the limit.
    let top = repo.ai_usage(30, 1).await.unwrap();
    assert_eq!(top.usage.len(), 1);
    assert_eq!((top.people, top.unpriced), (2, 1));
    assert!((top.cost_usd - 0.75).abs() < 1e-6);

    assert_eq!(
        repo.ai_usage(60, 10).await.unwrap().usage[0].user_id,
        "macro|boss@quewd.com"
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn lists_paypal_subscriptions(pool: PgPool) {
    let repo = seeded(pool).await;
    let page = repo.paypal_subscriptions(10).await.unwrap();
    assert_eq!(page.total, 1);
    let subs = page.items;
    assert_eq!(subs.len(), 1);
    assert_eq!(subs[0].email.as_deref(), Some("ada_x@example.com"));
    assert_eq!(subs[0].status, "ACTIVE");
}
