use chrono::{Duration, TimeZone};
use quewd_db_migrator::MACRO_DB_MIGRATIONS;

use super::*;
use crate::domain::store_purchases::Environment;

const USER: &str = "macro|buyer@example.com";
const PAYER: Uuid = Uuid::from_u128(0x0193_a3f0_0000_7000_8000_0000_0000_0001);

fn now() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 18, 12, 0, 0).unwrap()
}

async fn account(pool: &PgPool) {
    sqlx::query(
        "INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES ($1, $2, $3, $4)",
    )
    .bind(PAYER)
    .bind(PAYER.to_string())
    .bind("buyer@example.com")
    .bind(format!("cus_{PAYER}"))
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(r#"INSERT INTO "User" (id, email, macro_user_id) VALUES ($1, $2, $3)"#)
        .bind(USER)
        .bind("buyer@example.com")
        .bind(PAYER)
        .execute(pool)
        .await
        .unwrap();
}

fn new_row(store_ref: &str) -> NewPurchase {
    NewPurchase {
        id: Uuid::now_v7(),
        platform: Platform::Apple,
        store_ref: store_ref.into(),
        user_id: USER.into(),
        product_id: "p.premium".into(),
        kind: ProductKind::Plan(ProductTier::Opus),
        environment: Environment::Sandbox,
        state: StoreState::Pending,
        trial: false,
        expires_at: None,
        event_at: now(),
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn insert_is_once_and_reads_back_with_the_payer(pool: PgPool) {
    account(&pool).await;
    let store = PgStorePurchases::new(pool);
    let row = new_row("1000");
    assert!(store.insert(&row).await.unwrap());
    // A second insert of the same lineage changes nothing.
    assert!(!store.insert(&new_row("1000")).await.unwrap());
    let read = store.get(Platform::Apple, "1000").await.unwrap().unwrap();
    assert_eq!(read.id, row.id);
    assert_eq!(read.payer, PAYER);
    assert_eq!(read.user_id, USER);
    assert_eq!(read.state, StoreState::Pending);
    assert!(store.get(Platform::Google, "1000").await.unwrap().is_none());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn an_older_update_never_overwrites_a_newer_state(pool: PgPool) {
    account(&pool).await;
    let store = PgStorePurchases::new(pool);
    let row = new_row("1000");
    store.insert(&row).await.unwrap();
    let update = |state, at| PurchaseUpdate {
        id: row.id,
        product_id: "p.premium".into(),
        state,
        expires_at: Some(now() + Duration::days(30)),
        event_at: at,
        trial: false,
        credits_granted: false,
        credits_reversed: false,
    };
    store
        .update(&update(StoreState::Active, now() + Duration::hours(2)))
        .await
        .unwrap();
    store
        .update(&update(StoreState::Expired, now() + Duration::hours(1)))
        .await
        .unwrap();
    let read = store.get(Platform::Apple, "1000").await.unwrap().unwrap();
    assert_eq!(read.state, StoreState::Active);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_notification_id_is_taken_once(pool: PgPool) {
    let store = PgStorePurchases::new(pool);
    assert!(
        store
            .begin_notification(Platform::Apple, "n1")
            .await
            .unwrap()
    );
    assert!(
        !store
            .begin_notification(Platform::Apple, "n1")
            .await
            .unwrap()
    );
    assert!(
        store
            .begin_notification(Platform::Google, "n1")
            .await
            .unwrap()
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn lapsed_lists_only_live_plans_past_their_period(pool: PgPool) {
    account(&pool).await;
    let store = PgStorePurchases::new(pool);
    for (store_ref, state, days) in [
        ("1", StoreState::Active, -1),
        ("2", StoreState::Active, 5),
        ("3", StoreState::Expired, -1),
    ] {
        let row = new_row(store_ref);
        store.insert(&row).await.unwrap();
        store
            .update(&PurchaseUpdate {
                id: row.id,
                product_id: "p.premium".into(),
                state,
                expires_at: Some(now() + Duration::days(days)),
                event_at: now() + Duration::minutes(1),
                trial: false,
                credits_granted: false,
                credits_reversed: false,
            })
            .await
            .unwrap();
    }
    let lapsed = store.lapsed(now()).await.unwrap();
    assert_eq!(
        lapsed
            .iter()
            .map(|r| r.store_ref.as_str())
            .collect::<Vec<_>>(),
        ["1"]
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_deleted_account_takes_its_purchases_with_it(pool: PgPool) {
    account(&pool).await;
    let store = PgStorePurchases::new(pool.clone());
    store.insert(&new_row("1000")).await.unwrap();
    sqlx::query(r#"DELETE FROM "User" WHERE id = $1"#)
        .bind(USER)
        .execute(&pool)
        .await
        .unwrap();
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM store_transaction")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(left, 0);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_pack_reversal_is_booked_once_against_the_payer_of_the_grant(pool: PgPool) {
    account(&pool).await;
    let granted = Uuid::now_v7();
    sqlx::query("INSERT INTO ai_credit_ledger (id, user_id, kind, delta_cents, note) VALUES ($1, $2, 'grant', 1000, 'store')")
        .bind(granted)
        .bind(USER)
        .execute(&pool)
        .await
        .unwrap();
    let reversal = Uuid::now_v7();
    for expected in [true, false] {
        let booked = reverse(&pool, granted, reversal, 1000).await;
        assert_eq!(booked, expected);
    }
    let balance: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(delta_cents),0)::bigint FROM ai_credit_ledger WHERE user_id = $1",
    )
    .bind(USER)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(balance, 0);
    // A grant that never existed reverses nothing.
    assert!(!reverse(&pool, Uuid::now_v7(), Uuid::now_v7(), 5).await);
}

async fn reverse(pool: &PgPool, granted: Uuid, id: Uuid, cents: u32) -> bool {
    reverse_ledger(pool, granted, id, cents, "store refund")
        .await
        .unwrap()
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn another_live_plan_keeps_access_when_one_ends(pool: PgPool) {
    account(&pool).await;
    let store = PgStorePurchases::new(pool.clone());
    let live = |store_ref: &'static str| {
        let store = store.clone();
        async move {
            let row = new_row(store_ref);
            store.insert(&row).await.unwrap();
            store
                .update(&PurchaseUpdate {
                    id: row.id,
                    product_id: "p.premium".into(),
                    state: StoreState::Active,
                    expires_at: Some(now() + Duration::days(5)),
                    event_at: now() + Duration::minutes(1),
                    trial: false,
                    credits_granted: false,
                    credits_reversed: false,
                })
                .await
                .unwrap();
        }
    };
    let other = |pool: PgPool| async move {
        let plans = other_live_plans(&pool, USER, Platform::Apple, "1", now())
            .await
            .unwrap();
        plans.paypal || !plans.store_products.is_empty()
    };
    live("1").await;
    // Its own lineage does not count against itself.
    assert!(!other(pool.clone()).await);
    live("2").await;
    assert!(other(pool.clone()).await);
    sqlx::query("DELETE FROM store_transaction WHERE store_ref = '2'")
        .execute(&pool)
        .await
        .unwrap();
    assert!(!other(pool.clone()).await);
    // A live PayPal subscription counts, a team seat does not.
    for (id, for_team) in [("I-TEAM", true), ("I-OWN", false)] {
        sqlx::query("INSERT INTO paypal_subscription (id, user_id, plan_id, status, payer, for_team) VALUES ($1, $2, 'P-ABC', 'ACTIVE', $3, $4)")
            .bind(id)
            .bind(USER)
            .bind(PAYER)
            .bind(for_team)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(other(pool.clone()).await, !for_team);
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_claim_that_never_finished_is_handed_out_again_but_a_finished_one_is_not(pool: PgPool) {
    let store = PgStorePurchases::new(pool.clone());
    assert!(
        store
            .begin_notification(Platform::Apple, "n1")
            .await
            .unwrap()
    );
    // Another request is still applying it.
    assert!(
        !store
            .begin_notification(Platform::Apple, "n1")
            .await
            .unwrap()
    );
    // The request that held it was dropped: a minute later it is retried.
    sqlx::query("UPDATE store_notification SET received_at = now() - interval '2 minutes'")
        .execute(&pool)
        .await
        .unwrap();
    assert!(
        store
            .begin_notification(Platform::Apple, "n1")
            .await
            .unwrap()
    );
    store
        .finish_notification(Platform::Apple, "n1")
        .await
        .unwrap();
    sqlx::query("UPDATE store_notification SET received_at = now() - interval '2 minutes'")
        .execute(&pool)
        .await
        .unwrap();
    assert!(
        !store
            .begin_notification(Platform::Apple, "n1")
            .await
            .unwrap()
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn changes_to_one_lineage_wait_for_each_other(pool: PgPool) {
    let store = PgStorePurchases::new(pool);
    let first = store.lock_lineage(Platform::Apple, "1000").await.unwrap();
    // Another lineage is not held up.
    drop(store.lock_lineage(Platform::Apple, "2000").await.unwrap());
    let waiting = tokio::time::timeout(
        std::time::Duration::from_millis(300),
        store.lock_lineage(Platform::Apple, "1000"),
    )
    .await;
    assert!(
        waiting.is_err(),
        "the second change must wait for the first"
    );
    drop(first);
    drop(store.lock_lineage(Platform::Apple, "1000").await.unwrap());
}
