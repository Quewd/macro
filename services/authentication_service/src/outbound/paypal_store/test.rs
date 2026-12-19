use chrono::{Duration, TimeZone};
use quewd_db_migrator::QUEWD_DB_MIGRATIONS;

use super::*;

const USER: &str = "macro|buyer@example.com";
const PAYER: uuid::Uuid = uuid::Uuid::from_u128(0x0193_a3f0_0000_7000_8000_0000_0000_0001);

async fn account(pool: &PgPool) {
    let id = PAYER;
    sqlx::query!(
        "INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES ($1, $2, $3, $4)",
        id,
        id.to_string(),
        "buyer@example.com",
        format!("cus_{id}"),
    )
    .execute(pool)
    .await
    .unwrap();
    sqlx::query!(
        r#"INSERT INTO "User" (id, email, macro_user_id) VALUES ($1, $2, $3)"#,
        USER,
        "buyer@example.com",
        id,
    )
    .execute(pool)
    .await
    .unwrap();
}

fn now() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 9, 12, 0, 0).unwrap()
}

fn row(id: &str) -> StoredSubscription {
    StoredSubscription {
        id: id.into(),
        user_id: USER.into(),
        plan_id: "P-TRIAL".into(),
        status: PayPalStatus::ApprovalPending,
        next_billing_time: None,
        access_until: None,
        payer: PAYER,
        for_team: false,
        team_id: None,
        quantity: 1,
        duplicate: false,
    }
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn insert_save_and_read_back(pool: PgPool) {
    account(&pool).await;
    let store = PgPayPalStore::new(pool);
    store.insert(&row("I-1")).await.unwrap();
    // A repeated insert changes nothing.
    store.insert(&row("I-1")).await.unwrap();
    assert_eq!(store.get("I-1").await.unwrap(), Some(row("I-1")));

    let active = StoredSubscription {
        status: PayPalStatus::Active,
        next_billing_time: Some(now() + Duration::days(30)),
        ..row("I-1")
    };
    store.save(&active).await.unwrap();
    assert_eq!(store.get("I-1").await.unwrap(), Some(active.clone()));
    assert_eq!(store.for_user(USER).await.unwrap(), vec![active]);
    assert_eq!(store.get("I-2").await.unwrap(), None);
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn ended_lists_only_cancelled_rows_past_their_access(pool: PgPool) {
    account(&pool).await;
    let store = PgPayPalStore::new(pool);
    for (id, status, until) in [
        (
            "I-1",
            PayPalStatus::Cancelled,
            Some(now() - Duration::hours(1)),
        ),
        (
            "I-2",
            PayPalStatus::Cancelled,
            Some(now() + Duration::days(1)),
        ),
        (
            "I-3",
            PayPalStatus::Active,
            Some(now() - Duration::hours(1)),
        ),
        ("I-4", PayPalStatus::Cancelled, None),
    ] {
        store.insert(&row(id)).await.unwrap();
        store
            .save(&StoredSubscription {
                status,
                access_until: until,
                ..row(id)
            })
            .await
            .unwrap();
    }
    let ended: Vec<String> = store
        .ended(now())
        .await
        .unwrap()
        .into_iter()
        .map(|row| row.id)
        .collect();
    assert_eq!(ended, vec!["I-1".to_owned()]);
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn rows_go_with_their_account(pool: PgPool) {
    account(&pool).await;
    let store = PgPayPalStore::new(pool.clone());
    store.insert(&row("I-1")).await.unwrap();
    sqlx::query!(r#"DELETE FROM "User" WHERE id = $1"#, USER)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(store.get("I-1").await.unwrap(), None);
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn the_payer_id_is_the_quewd_user_and_quantity_round_trips(pool: PgPool) {
    account(&pool).await;
    let store = PgPayPalStore::new(pool.clone());
    let row = StoredSubscription {
        quantity: 4,
        ..row("I-1")
    };
    store.insert(&row).await.unwrap();
    assert_eq!(store.get("I-1").await.unwrap(), Some(row));
    let found = sqlx::query_scalar!(r#"SELECT macro_user_id FROM "User" WHERE id = $1"#, USER)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(found, PAYER);
}

/// One account's billing lock: a second holder waits until the first is
/// dropped; another account is never blocked.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn the_account_lock_serializes_one_account_only(pool: PgPool) {
    let store = PgPayPalStore::new(pool);
    let first = store.lock(USER).await.unwrap();
    // Another account goes straight through.
    let other = tokio::time::timeout(
        std::time::Duration::from_secs(2),
        store.lock("macro|other@example.com"),
    )
    .await
    .expect("another account is not blocked")
    .unwrap();
    drop(other);
    // The same account waits while the first holds it...
    assert!(
        tokio::time::timeout(std::time::Duration::from_millis(300), store.lock(USER))
            .await
            .is_err()
    );
    // ...and gets it once the first is dropped.
    drop(first);
    let second = tokio::time::timeout(std::time::Duration::from_secs(5), store.lock(USER))
        .await
        .expect("released on drop")
        .unwrap();
    drop(second);
}

/// The duplicate mark survives a save and read back.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn the_duplicate_mark_is_saved(pool: PgPool) {
    account(&pool).await;
    let store = PgPayPalStore::new(pool);
    store.insert(&row("I-1")).await.unwrap();
    let marked = StoredSubscription {
        status: PayPalStatus::Cancelled,
        duplicate: true,
        ..row("I-1")
    };
    store.save(&marked).await.unwrap();
    assert_eq!(store.get("I-1").await.unwrap(), Some(marked));
}

/// R20 (second review 3): many requests waiting on one account's lock never
/// take every pooled connection: the holder still gets one for its reads
/// and saves, and the others then get the lock in turn.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn waiting_on_one_accounts_lock_leaves_connections_for_the_holder(
    _options: sqlx::postgres::PgPoolOptions,
    connect: sqlx::postgres::PgConnectOptions,
) {
    let small = sqlx::postgres::PgPoolOptions::new()
        .max_connections(3)
        .acquire_timeout(std::time::Duration::from_secs(3))
        .connect_with(connect)
        .await
        .unwrap();
    account(&small).await;
    let store = PgPayPalStore::new(small);
    store.insert(&row("I-1")).await.unwrap();
    let holder = store.lock(USER).await.unwrap();
    let waiters: Vec<_> = (0..6)
        .map(|_| {
            let store = store.clone();
            tokio::spawn(async move {
                let guard = store.lock(USER).await.unwrap();
                store.get("I-1").await.unwrap();
                drop(guard);
            })
        })
        .collect();
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    // The holder still reads and saves while six requests wait.
    store.get("I-1").await.expect("a connection for the holder");
    store
        .save(&row("I-1"))
        .await
        .expect("a connection for the holder");
    drop(holder);
    for waiter in waiters {
        tokio::time::timeout(std::time::Duration::from_secs(10), waiter)
            .await
            .expect("each waiter gets the lock in turn")
            .unwrap();
    }
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn stale_pending_lists_only_checkouts_awaiting_approval_past_the_cutoff(pool: PgPool) {
    account(&pool).await;
    let store = PgPayPalStore::new(pool.clone());
    for id in ["I-1", "I-2", "I-3"] {
        store.insert(&row(id)).await.unwrap();
    }
    store
        .save(&StoredSubscription {
            status: PayPalStatus::Active,
            ..row("I-2")
        })
        .await
        .unwrap();
    // I-1 and I-2 were created two days ago; I-3 just now.
    sqlx::query(
        "UPDATE paypal_subscription SET created_at = now() - interval '2 days' WHERE id IN ('I-1', 'I-2')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let stale: Vec<String> = store
        .stale_pending(Utc::now() - Duration::hours(24))
        .await
        .unwrap()
        .into_iter()
        .map(|row| row.id)
        .collect();
    assert_eq!(stale, vec!["I-1".to_owned()]);
}
