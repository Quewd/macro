use chrono::{Duration, TimeZone};
use macro_db_migrator::MACRO_DB_MIGRATIONS;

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
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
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

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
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

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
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

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn the_payer_id_is_the_macro_user_and_quantity_round_trips(pool: PgPool) {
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

/// Two syncs at once: the first starts its subscription, the same one again
/// finds it started, and a second subscription for the same plan (or a
/// second trial) is a duplicate, run concurrently or not.
#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn claim_start_lets_one_subscription_start_per_plan(pool: PgPool) {
    account(&pool).await;
    let store = PgPayPalStore::new(pool);
    for id in ["I-1", "I-2", "I-3"] {
        store.insert(&row(id)).await.unwrap();
    }
    let (one, two) = (row("I-1"), row("I-2"));
    let (a, b) = tokio::join!(
        store.claim_start(&one, PayPalStatus::Active, false, now()),
        store.claim_start(&two, PayPalStatus::Active, false, now()),
    );
    let mut claims = [a.unwrap(), b.unwrap()];
    claims.sort_by_key(|claim| *claim == Claim::Duplicate);
    assert_eq!(claims, [Claim::Started, Claim::Duplicate]);
    let started = if store.get("I-1").await.unwrap().unwrap().status == PayPalStatus::Active {
        "I-1"
    } else {
        "I-2"
    };
    assert_eq!(
        store
            .claim_start(&row(started), PayPalStatus::Active, true, now())
            .await
            .unwrap(),
        Claim::AlreadyStarted
    );
    // A used trial is a duplicate even with nothing else live.
    store
        .save(&StoredSubscription {
            status: PayPalStatus::Cancelled,
            ..row(started)
        })
        .await
        .unwrap();
    assert_eq!(
        store
            .claim_start(&row("I-3"), PayPalStatus::Active, true, now())
            .await
            .unwrap(),
        Claim::Duplicate
    );
    assert_eq!(
        store
            .claim_start(&row("I-3"), PayPalStatus::Active, false, now())
            .await
            .unwrap(),
        Claim::Started
    );
}
