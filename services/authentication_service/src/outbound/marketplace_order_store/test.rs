use chrono::TimeZone;
use quewd_db_migrator::MACRO_DB_MIGRATIONS;

use super::*;
use crate::service::marketplace_orders::FileKind;

const BUYER: &str = "macro|buyer@example.com";
const SELLER: &str = "macro|seller@example.com";

async fn account(pool: &PgPool, user: &str, n: u128) {
    let id = Uuid::from_u128(n);
    let email = user.trim_start_matches("macro|");
    sqlx::query!(
        "INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES ($1, $2, $3, $4)",
        id,
        id.to_string(),
        email,
        format!("cus_{id}"),
    )
    .execute(pool)
    .await
    .unwrap();
    sqlx::query!(
        r#"INSERT INTO "User" (id, email, macro_user_id) VALUES ($1, $2, $3)"#,
        user,
        email,
        id,
    )
    .execute(pool)
    .await
    .unwrap();
}

async fn listing(pool: &PgPool) {
    sqlx::query!(
        r#"INSERT INTO marketplace_listing (store_slug, listing_slug, title, seller_user_id, seller_name, packages)
        VALUES ('reelroom', 'spokesperson', 'Spokesperson', $1, 'Seller',
            '[{"key":"tier-1","title":"Basic","priceCents":15000,"deliveryDays":2,"revisionCount":1,
               "wordPricing":{"includedWords":150,"wordsPerIncrement":25,"pricePerIncrementCents":2500},
               "deliverables":["Raw 4K footage"]}]')"#,
        SELLER,
    )
    .execute(pool)
    .await
    .unwrap();
}

fn now() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 12, 12, 0, 0).unwrap()
}

fn order(id: u128) -> Order {
    Order {
        id: Uuid::from_u128(id),
        store_slug: "reelroom".into(),
        listing_slug: "spokesperson".into(),
        title: "Spokesperson".into(),
        package_key: "tier-1".into(),
        package_title: "Basic".into(),
        words: Some(150),
        amount_cents: 15_000,
        currency: "USD".into(),
        buyer_user_id: Some(BUYER.into()),
        buyer_email: Some("buyer@example.com".into()),
        buyer_name: "buyer@example.com".into(),
        seller_user_id: Some(SELLER.into()),
        seller_name: "Seller".into(),
        brief: "brief".into(),
        status: OrderStatus::AwaitingPayment,
        delivery_days: 2,
        revisions_allowed: 1,
        revisions_used: 0,
        paypal_order_id: None,
        due_at: None,
        paid_at: None,
        created_at: now(),
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn reads_listings_with_their_packages(pool: PgPool) {
    account(&pool, SELLER, 2).await;
    listing(&pool).await;
    let store = PgOrderStore::new(pool);
    let found = store.listing("reelroom", "spokesperson").await.unwrap().unwrap();
    assert_eq!(found.seller_user_id, SELLER);
    assert_eq!(found.packages[0].price_cents, 15_000);
    assert_eq!(
        found.packages[0].word_pricing.unwrap().price_per_increment_cents,
        2_500
    );
    assert_eq!(store.listing("reelroom", "nope").await.unwrap(), None);
}

/// Must not break (storage half): paid is one conditional write; a second
/// mark changes nothing and records no second capture.
#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn an_order_is_marked_paid_once(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    let store = PgOrderStore::new(pool.clone());
    store.insert(&order(10)).await.unwrap();
    store.set_paypal_order(Uuid::from_u128(10), "PP1").await.unwrap();
    assert!(store.mark_paid(Uuid::from_u128(10), "CAP1", now()).await.unwrap());
    assert!(!store.mark_paid(Uuid::from_u128(10), "CAP2", now()).await.unwrap());
    let read = store.by_paypal_order("PP1").await.unwrap().unwrap();
    assert_eq!(read.status, OrderStatus::InProgress);
    assert_eq!(read.paid_at, Some(now()));
    assert_eq!(read.due_at, Some(now() + chrono::Duration::days(2)));
    let capture = sqlx::query_scalar!(
        "SELECT paypal_capture_id FROM marketplace_order WHERE id = $1",
        Uuid::from_u128(10)
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(capture.as_deref(), Some("CAP1"));
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_capture_wins_over_a_cancel_that_raced_it(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    let store = PgOrderStore::new(pool.clone());
    store.insert(&order(10)).await.unwrap();
    store.set_paypal_order(Uuid::from_u128(10), "PP1").await.unwrap();
    assert!(
        store
            .set_status(Uuid::from_u128(10), OrderStatus::AwaitingPayment, OrderStatus::Canceled, now())
            .await
            .unwrap()
    );
    assert!(store.mark_paid(Uuid::from_u128(10), "CAP1", now()).await.unwrap());
    assert!(!store.mark_paid(Uuid::from_u128(10), "CAP2", now()).await.unwrap());
    let read = store.by_paypal_order("PP1").await.unwrap().unwrap();
    assert_eq!(read.status, OrderStatus::InProgress);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn the_database_refuses_a_paid_status_without_a_capture(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    let store = PgOrderStore::new(pool.clone());
    store.insert(&order(10)).await.unwrap();
    assert!(
        store
            .set_status(Uuid::from_u128(10), OrderStatus::AwaitingPayment, OrderStatus::InProgress, now())
            .await
            .is_err()
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn the_thread_and_steps_are_conditional_writes(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    let store = PgOrderStore::new(pool);
    let id = Uuid::from_u128(10);
    store.insert(&order(10)).await.unwrap();
    store.set_paypal_order(id, "PP1").await.unwrap();
    store.mark_paid(id, "CAP1", now()).await.unwrap();

    let delivery = Delivery {
        id: Uuid::from_u128(20),
        sequence: 1,
        message: "first".into(),
        files: vec![DeliveryFile {
            kind: FileKind::Document,
            ref_id: "doc-1".into(),
            name: "cut.mp4".into(),
            linked: false,
        }],
        created_at: now(),
    };
    assert!(store.deliver(id, OrderStatus::InProgress, SELLER, &delivery).await.unwrap());
    // A stale second delivery from the old status writes nothing.
    let mut again = delivery.clone();
    again.id = Uuid::from_u128(21);
    again.sequence = 2;
    assert!(!store.deliver(id, OrderStatus::InProgress, SELLER, &again).await.unwrap());

    let revision = Revision {
        id: Uuid::from_u128(30),
        note: "shorter".into(),
        created_at: now(),
    };
    assert!(store.request_revision(id, BUYER, &revision).await.unwrap());
    // The one revision is used.
    let mut second = revision.clone();
    second.id = Uuid::from_u128(31);
    assert!(!store.request_revision(id, BUYER, &second).await.unwrap());

    store
        .add_message(
            id,
            BUYER,
            &Message {
                id: Uuid::from_u128(40),
                author_role: Role::Buyer,
                author_name: "buyer".into(),
                body: "hi".into(),
                created_at: now(),
            },
        )
        .await
        .unwrap();

    let thread = store.thread(id).await.unwrap();
    assert_eq!(thread.deliveries.len(), 1);
    assert_eq!(thread.deliveries[0].files[0].ref_id, "doc-1");
    assert_eq!(thread.revisions.len(), 1);
    assert_eq!(thread.messages[0].author_role, Role::Buyer);
    let order = store.order(id).await.unwrap().unwrap();
    assert_eq!(order.status, OrderStatus::InRevision);
    assert_eq!(order.revisions_used, 1);

    assert_eq!(store.for_person(BUYER, Some("buyer@example.com")).await.unwrap().len(), 1);
    assert_eq!(store.for_person(SELLER, None).await.unwrap().len(), 1);
    assert_eq!(store.person(BUYER).await.unwrap().unwrap().0, "buyer@example.com");
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn an_imported_order_without_an_account_is_found_by_email(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    sqlx::query!(
        r#"INSERT INTO marketplace_order (id, store_slug, listing_slug, title, package_key, package_title,
            amount_cents, currency, buyer_email, buyer_name, seller_user_id, seller_name, status, legacy_id)
        VALUES ($1, 'reelroom', 'spokesperson', 'Spokesperson', 'tier-1', 'Basic', 15000, 'USD',
            'Buyer@Example.com', 'Buyer', $2, 'Seller', 'complete', 'old-1')"#,
        Uuid::from_u128(50),
        SELLER,
    )
    .execute(&pool)
    .await
    .unwrap();
    let store = PgOrderStore::new(pool);
    let mine = store.for_person(BUYER, Some("buyer@example.com")).await.unwrap();
    assert_eq!(mine.len(), 1);
    assert_eq!(mine[0].status, OrderStatus::Complete);
    assert!(store.for_person("macro|x@example.com", Some("x@example.com")).await.unwrap().is_empty());
}
