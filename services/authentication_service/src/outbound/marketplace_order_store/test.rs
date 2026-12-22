use chrono::TimeZone;
use quewd_db_migrator::QUEWD_DB_MIGRATIONS;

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
        paypal_approve_url: None,
        paypal_capture_id: None,
        due_at: None,
        paid_at: None,
        requirements_submitted_at: None,
        requirements_reminded_at: None,
        requirements_skipped_at: None,
        delivered_at: None,
        auto_completed_at: None,
        extension_requested_at: None,
        extension_due_at: None,
        extension_reason: None,
        task_id: None,
        created_at: now(),
    }
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn reads_listings_with_their_packages(pool: PgPool) {
    account(&pool, SELLER, 2).await;
    listing(&pool).await;
    let store = PgOrderStore::new(pool);
    let found = store
        .listing("reelroom", "spokesperson")
        .await
        .unwrap()
        .unwrap();
    assert_eq!(found.seller_user_id, SELLER);
    assert_eq!(found.packages[0].price_cents, 15_000);
    assert_eq!(
        found.packages[0]
            .word_pricing
            .unwrap()
            .price_per_increment_cents,
        2_500
    );
    assert_eq!(store.listing("reelroom", "nope").await.unwrap(), None);
}

/// Must not break (storage half): paid is one conditional write; a second
/// mark changes nothing and records no second capture.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn an_order_is_marked_paid_once(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    let store = PgOrderStore::new(pool.clone());
    store.insert(&order(10)).await.unwrap();
    store
        .set_paypal_order(Uuid::from_u128(10), "PP1", "https://pay.example/PP1")
        .await
        .unwrap();
    assert!(
        store
            .mark_paid(Uuid::from_u128(10), "CAP1", now())
            .await
            .unwrap()
    );
    assert!(
        !store
            .mark_paid(Uuid::from_u128(10), "CAP2", now())
            .await
            .unwrap()
    );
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

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_capture_wins_over_a_cancel_that_raced_it(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    let store = PgOrderStore::new(pool.clone());
    store.insert(&order(10)).await.unwrap();
    store
        .set_paypal_order(Uuid::from_u128(10), "PP1", "https://pay.example/PP1")
        .await
        .unwrap();
    assert!(
        store
            .set_status(
                Uuid::from_u128(10),
                OrderStatus::AwaitingPayment,
                OrderStatus::Canceled,
                now()
            )
            .await
            .unwrap()
    );
    assert!(
        store
            .mark_paid(Uuid::from_u128(10), "CAP1", now())
            .await
            .unwrap()
    );
    assert!(
        !store
            .mark_paid(Uuid::from_u128(10), "CAP2", now())
            .await
            .unwrap()
    );
    let read = store.by_paypal_order("PP1").await.unwrap().unwrap();
    assert_eq!(read.status, OrderStatus::InProgress);
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn the_database_refuses_a_paid_status_without_a_capture(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    let store = PgOrderStore::new(pool.clone());
    store.insert(&order(10)).await.unwrap();
    assert!(
        store
            .set_status(
                Uuid::from_u128(10),
                OrderStatus::AwaitingPayment,
                OrderStatus::InProgress,
                now()
            )
            .await
            .is_err()
    );
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn the_thread_and_steps_are_conditional_writes(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    document(&pool, DOC, SELLER).await;
    let store = PgOrderStore::new(pool);
    let id = Uuid::from_u128(10);
    store.insert(&order(10)).await.unwrap();
    store
        .set_paypal_order(id, "PP1", "https://pay.example/PP1")
        .await
        .unwrap();
    store.mark_paid(id, "CAP1", now()).await.unwrap();

    let delivery = Delivery {
        id: Uuid::from_u128(20),
        sequence: 1,
        message: "first".into(),
        files: vec![DeliveryFile {
            kind: FileKind::Document,
            ref_id: DOC.into(),
            name: "cut.mp4".into(),
            linked: false,
        }],
        created_at: now(),
    };
    assert_eq!(
        store
            .deliver(id, OrderStatus::InProgress, SELLER, BUYER, &delivery)
            .await
            .unwrap(),
        Delivered::Done
    );
    // A stale second delivery from the old status writes nothing.
    let mut again = delivery.clone();
    again.id = Uuid::from_u128(21);
    again.sequence = 2;
    assert_eq!(
        store
            .deliver(id, OrderStatus::InProgress, SELLER, BUYER, &again)
            .await
            .unwrap(),
        Delivered::StatusChanged
    );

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
                author_role: Author::Buyer,
                author_name: "buyer".into(),
                body: "hi".into(),
                created_at: now(),
            },
        )
        .await
        .unwrap();

    let thread = store.thread(id).await.unwrap();
    assert_eq!(thread.deliveries.len(), 1);
    assert_eq!(thread.deliveries[0].files[0].ref_id, DOC);
    assert_eq!(thread.revisions.len(), 1);
    assert_eq!(thread.messages[0].author_role, Author::Buyer);
    let order = store.order(id).await.unwrap().unwrap();
    assert_eq!(order.status, OrderStatus::InRevision);
    assert_eq!(order.revisions_used, 1);

    assert_eq!(store.for_person(BUYER).await.unwrap().len(), 1);
    assert_eq!(store.for_person(SELLER).await.unwrap().len(), 1);
    assert_eq!(
        store.person(BUYER).await.unwrap().unwrap().email,
        "buyer@example.com"
    );
}

async fn imported(pool: &PgPool, id: u128, email: &str) {
    sqlx::query!(
        r#"INSERT INTO marketplace_order (id, store_slug, listing_slug, title, package_key, package_title,
            amount_cents, currency, buyer_email, buyer_name, seller_user_id, seller_name, status, legacy_id)
        VALUES ($1, 'reelroom', 'spokesperson', 'Spokesperson', 'tier-1', 'Basic', 15000, 'USD',
            $2, 'Buyer', $3, 'Seller', 'complete', $4)"#,
        Uuid::from_u128(id),
        email,
        SELLER,
        format!("old-{id}"),
    )
    .execute(pool)
    .await
    .unwrap();
}

async fn verify(pool: &PgPool, n: u128, email: &str) {
    sqlx::query!(
        "INSERT INTO macro_user_email_verification (macro_user_id, email, is_verified) VALUES ($1, $2, true)",
        Uuid::from_u128(n),
        email,
    )
    .execute(pool)
    .await
    .unwrap();
}

async fn document(pool: &PgPool, id: &str, owner: &str) {
    sqlx::query!(
        r#"INSERT INTO "Document" (id, name, owner) VALUES ($1, 'cut', $2)"#,
        id,
        owner,
    )
    .execute(pool)
    .await
    .unwrap();
}

const DOC: &str = "0193b6f2-0000-7000-8000-000000000001";
const OTHER_DOC: &str = "0193b6f2-0000-7000-8000-000000000002";

/// An imported order is listed for nobody until a verified account claims
/// it; the claim goes by email, case-insensitively, once.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn an_imported_order_is_claimed_by_email(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    imported(&pool, 50, "Buyer@Example.com").await;
    let store = PgOrderStore::new(pool.clone());
    assert!(store.for_person(BUYER).await.unwrap().is_empty());
    assert!(!store.person(BUYER).await.unwrap().unwrap().email_verified);
    verify(&pool, 1, "buyer@example.com").await;
    assert!(store.person(BUYER).await.unwrap().unwrap().email_verified);
    assert_eq!(store.claim(BUYER, "buyer@example.com").await.unwrap(), 1);
    assert_eq!(store.claim(BUYER, "buyer@example.com").await.unwrap(), 0);
    let mine = store.for_person(BUYER).await.unwrap();
    assert_eq!(mine.len(), 1);
    assert_eq!(mine[0].status, OrderStatus::Complete);
}

/// A deleted buyer's orders never pass to whoever registers the same email
/// next: deleting the account clears the order's email too.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_deleted_buyers_orders_are_detached_from_the_email(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    imported(&pool, 50, "buyer@example.com").await;
    let store = PgOrderStore::new(pool.clone());
    assert_eq!(store.claim(BUYER, "buyer@example.com").await.unwrap(), 1);
    sqlx::query!(r#"DELETE FROM "User" WHERE id = $1"#, BUYER)
        .execute(&pool)
        .await
        .unwrap();
    let email = sqlx::query_scalar!(
        "SELECT buyer_email FROM marketplace_order WHERE id = $1",
        Uuid::from_u128(50)
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(email, None);
    let next = "macro|buyer2@example.com";
    account(&pool, next, 3).await;
    assert_eq!(store.claim(next, "buyer@example.com").await.unwrap(), 0);
}

/// A delivery hands over only the seller's own documents, and the buyer can
/// view them only once the delivery is stored.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_delivery_shares_only_the_sellers_documents_with_the_buyer(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    document(&pool, DOC, SELLER).await;
    document(&pool, OTHER_DOC, BUYER).await;
    let store = PgOrderStore::new(pool.clone());
    let id = Uuid::from_u128(10);
    store.insert(&order(10)).await.unwrap();
    store
        .set_paypal_order(id, "PP1", "https://pay.example/PP1")
        .await
        .unwrap();
    store.mark_paid(id, "CAP1", now()).await.unwrap();
    let delivery = |doc: &str| Delivery {
        id: Uuid::now_v7(),
        sequence: 1,
        message: String::new(),
        files: vec![DeliveryFile {
            kind: FileKind::Document,
            ref_id: doc.into(),
            name: "cut.mp4".into(),
            linked: false,
        }],
        created_at: now(),
    };
    let grants = || async {
        sqlx::query_scalar!(
            "SELECT count(*) AS \"count!\" FROM entity_access WHERE source_id = $1 AND entity_type = 'document'",
            BUYER
        )
        .fetch_one(&pool)
        .await
        .unwrap()
    };
    assert_eq!(
        store
            .deliver(
                id,
                OrderStatus::InProgress,
                SELLER,
                BUYER,
                &delivery(OTHER_DOC)
            )
            .await
            .unwrap(),
        Delivered::NotSellersFiles
    );
    assert_eq!(grants().await, 0);
    assert!(store.thread(id).await.unwrap().deliveries.is_empty());
    assert_eq!(
        store
            .deliver(id, OrderStatus::InProgress, SELLER, BUYER, &delivery(DOC))
            .await
            .unwrap(),
        Delivered::Done
    );
    let level = sqlx::query_scalar!(
        r#"SELECT access_level::text AS "level!" FROM entity_access
        WHERE source_id = $1 AND entity_id = $2::text::uuid AND entity_type = 'document'"#,
        BUYER,
        DOC,
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(level, "view");
}

/// A paid order is never cancelled, and only a paid order is refunded, once.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_paid_order_refunds_once_and_never_cancels(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    let store = PgOrderStore::new(pool.clone());
    let id = Uuid::from_u128(10);
    store.insert(&order(10)).await.unwrap();
    store
        .set_paypal_order(id, "PP1", "https://pay.example/PP1")
        .await
        .unwrap();
    assert!(!store.mark_refunded(id, now()).await.unwrap());
    assert!(store.mark_paid(id, "CAP1", now()).await.unwrap());
    let read = store.by_capture("CAP1").await.unwrap().unwrap();
    assert_eq!(
        read.paypal_approve_url.as_deref(),
        Some("https://pay.example/PP1")
    );
    // No cancel is written over a captured payment.
    assert!(
        !store
            .set_status(id, OrderStatus::InProgress, OrderStatus::Canceled, now())
            .await
            .unwrap()
    );
    assert!(store.mark_refunded(id, now()).await.unwrap());
    assert!(!store.mark_refunded(id, now()).await.unwrap());
    assert_eq!(
        store.order(id).await.unwrap().unwrap().status,
        OrderStatus::Refunded
    );
}

/// Must not break (storage half): paid without a brief, the order waits on
/// requirements with no due date; the requirements start the clock once.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn requirements_start_the_clock_once(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    let store = PgOrderStore::new(pool.clone());
    let id = Uuid::from_u128(30);
    store
        .insert(&Order {
            brief: "  ".into(),
            ..order(30)
        })
        .await
        .unwrap();
    assert!(store.mark_paid(id, "CAP1", now()).await.unwrap());
    let paid = store.order(id).await.unwrap().unwrap();
    assert_eq!(paid.status, OrderStatus::AwaitingRequirements);
    assert_eq!(paid.due_at, None);

    let later = now() + chrono::Duration::hours(5);
    assert!(
        store
            .submit_requirements(id, "Script", later)
            .await
            .unwrap()
    );
    assert!(
        !store
            .submit_requirements(id, "Again", later + chrono::Duration::days(1))
            .await
            .unwrap()
    );
    let started = store.order(id).await.unwrap().unwrap();
    assert_eq!(started.status, OrderStatus::InProgress);
    assert_eq!(started.brief, "Script");
    assert_eq!(started.requirements_submitted_at, Some(later));
    assert_eq!(started.due_at, Some(later + chrono::Duration::days(2)));
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn an_order_goes_on_one_of_the_sellers_own_tasks_only(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    for (id, owner) in [
        ("task-seller", SELLER),
        ("task-seller-2", SELLER),
        ("task-buyer", BUYER),
    ] {
        document(&pool, id, owner).await;
        sqlx::query!(
            "INSERT INTO document_sub_type (document_id, sub_type) VALUES ($1, 'task')",
            id
        )
        .execute(&pool)
        .await
        .unwrap();
    }
    // A note of the seller's that is not a task.
    document(&pool, "note-seller", SELLER).await;
    let store = PgOrderStore::new(pool.clone());
    store.insert(&order(40)).await.unwrap();
    store.insert(&order(41)).await.unwrap();
    let (first, second) = (Uuid::from_u128(40), Uuid::from_u128(41));

    assert_eq!(
        store.link_task(first, SELLER, "task-buyer").await.unwrap(),
        Linked::NotSellersTask
    );
    assert_eq!(
        store
            .link_task(first, SELLER, "task-missing")
            .await
            .unwrap(),
        Linked::NotSellersTask
    );
    assert_eq!(
        store.link_task(first, SELLER, "note-seller").await.unwrap(),
        Linked::NotSellersTask
    );
    assert_eq!(
        store.link_task(first, SELLER, "task-seller").await.unwrap(),
        Linked::Done
    );
    // Again on the same task: fine. Another task, or another order on it: taken.
    assert_eq!(
        store.link_task(first, SELLER, "task-seller").await.unwrap(),
        Linked::Done
    );
    assert_eq!(
        store
            .link_task(first, SELLER, "task-seller-2")
            .await
            .unwrap(),
        Linked::Taken
    );
    assert_eq!(
        store
            .link_task(second, SELLER, "task-seller")
            .await
            .unwrap(),
        Linked::Taken
    );
    // Only the order's own seller links it.
    assert_eq!(
        store.link_task(second, BUYER, "task-buyer").await.unwrap(),
        Linked::Taken
    );
    let listed = store.for_person(SELLER).await.unwrap();
    let linked: Vec<_> = listed.iter().filter_map(|o| o.task_id.clone()).collect();
    assert_eq!(linked, vec!["task-seller".to_owned()]);
}

/// Rollback safety: a status this release cannot read (one a newer release
/// wrote) leaves the rest of the list readable.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn an_unreadable_order_never_fails_the_whole_list(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    let store = PgOrderStore::new(pool.clone());
    store.insert(&order(50)).await.unwrap();
    store.insert(&order(51)).await.unwrap();
    sqlx::query!("ALTER TABLE marketplace_order DROP CONSTRAINT marketplace_order_status_check")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query!(
        "UPDATE marketplace_order SET status = 'from_a_newer_release', paypal_capture_id = 'CAP51' WHERE id = $1",
        Uuid::from_u128(51)
    )
    .execute(&pool)
    .await
    .unwrap();
    for person in [BUYER, SELLER] {
        let listed = store.for_person(person).await.unwrap();
        let ids: Vec<_> = listed.iter().map(|o| o.id).collect();
        assert_eq!(ids, vec![Uuid::from_u128(50)]);
    }
}

async fn waiting(pool: &PgPool, n: u128) -> (PgOrderStore, Uuid) {
    let store = PgOrderStore::new(pool.clone());
    let id = Uuid::from_u128(n);
    store
        .insert(&Order {
            brief: String::new(),
            ..order(n)
        })
        .await
        .unwrap();
    assert!(
        store
            .mark_paid(id, &format!("CAP{n}"), now())
            .await
            .unwrap()
    );
    (store, id)
}

fn reminder(at: DateTime<Utc>) -> Message {
    Message {
        id: Uuid::now_v7(),
        author_role: Author::Seller,
        author_name: "Seller".into(),
        body: crate::domain::marketplace_orders::MANUAL_REMINDER_MESSAGE.into(),
        created_at: at,
    }
}

/// Must not break (storage half): only that order's seller reminds, and a
/// second press or a concurrent one never records a second reminder.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_reminder_is_recorded_once_and_only_by_the_orders_seller(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    account(&pool, "macro|other-seller@example.com", 3).await;
    let (store, id) = waiting(&pool, 60).await;

    assert_eq!(
        store
            .remind_requirements(id, BUYER, &reminder(now()))
            .await
            .unwrap(),
        Reminded::NotWaiting,
        "the buyer is not the seller"
    );
    assert_eq!(
        store
            .remind_requirements(id, "macro|other-seller@example.com", &reminder(now()))
            .await
            .unwrap(),
        Reminded::NotWaiting,
        "another seller's order"
    );

    // Eight presses at once: one reminder, one message.
    let notes: Vec<Message> = (0..8).map(|_| reminder(now())).collect();
    let presses = notes
        .iter()
        .map(|note| store.remind_requirements(id, SELLER, note));
    let results: Vec<Reminded> = futures::future::join_all(presses)
        .await
        .into_iter()
        .map(Result::unwrap)
        .collect();
    assert_eq!(
        results
            .iter()
            .filter(|r| matches!(r, Reminded::Sent { .. }))
            .count(),
        1,
        "{results:?}"
    );
    assert!(results.contains(&Reminded::Sent {
        buyer_user_id: Some(BUYER.into())
    }));
    assert_eq!(
        store
            .remind_requirements(id, SELLER, &reminder(now()))
            .await
            .unwrap(),
        Reminded::AlreadySent
    );
    let thread = store.thread(id).await.unwrap();
    assert_eq!(thread.messages.len(), 1);
    assert_eq!(
        store
            .order(id)
            .await
            .unwrap()
            .unwrap()
            .requirements_reminded_at,
        Some(now())
    );
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn notices_are_recorded_once_only_for_the_orders_people_while_waiting(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    account(&pool, "macro|stranger@example.com", 3).await;
    let (store, id) = waiting(&pool, 61).await;

    assert!(
        !store
            .record_notice(
                id,
                "brief-reminder:24h",
                "macro|stranger@example.com",
                now()
            )
            .await
            .unwrap(),
        "nobody hears about someone else's order"
    );
    let sweeps = (0..6).map(|_| store.record_notice(id, "brief-reminder:24h", BUYER, now()));
    let recorded = futures::future::join_all(sweeps)
        .await
        .into_iter()
        .filter(|r| *r.as_ref().unwrap())
        .count();
    assert_eq!(recorded, 1, "concurrent sweeps record a step once");
    assert!(
        store
            .record_notice(id, "brief-missing:72h", SELLER, now())
            .await
            .unwrap()
    );

    let due = store
        .awaiting_requirements(
            now() - chrono::Duration::days(1),
            now() + chrono::Duration::days(1),
            200,
        )
        .await
        .unwrap();
    assert_eq!(due.iter().map(|o| o.id).collect::<Vec<_>>(), vec![id]);

    assert!(
        store
            .submit_requirements(id, "Script", now())
            .await
            .unwrap()
    );
    assert!(
        !store
            .record_notice(id, "brief-reminder:72h", BUYER, now())
            .await
            .unwrap(),
        "stops when the brief arrives"
    );
    assert!(
        store
            .awaiting_requirements(
                now() - chrono::Duration::days(1),
                now() + chrono::Duration::days(1),
                200
            )
            .await
            .unwrap()
            .is_empty()
    );
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn skip_and_no_brief_cancel_are_conditional(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    let (store, id) = waiting(&pool, 62).await;
    let note = |at| Message {
        id: Uuid::now_v7(),
        author_role: Author::System,
        author_name: "Seller".into(),
        body: "Seller started without the brief.".into(),
        created_at: at,
    };
    assert!(
        !store
            .skip_requirements(id, BUYER, &note(now()))
            .await
            .unwrap()
    );
    let later = now() + chrono::Duration::hours(3);
    assert!(
        store
            .skip_requirements(id, SELLER, &note(later))
            .await
            .unwrap()
    );
    assert!(
        !store
            .skip_requirements(id, SELLER, &note(later))
            .await
            .unwrap()
    );
    let started = store.order(id).await.unwrap().unwrap();
    assert_eq!(started.status, OrderStatus::InProgress);
    assert_eq!(started.due_at, Some(later + chrono::Duration::days(2)));
    assert_eq!(started.requirements_skipped_at, Some(later));

    let (store, other) = waiting(&pool, 63).await;
    assert!(
        !store
            .cancel_without_brief(other, now() - chrono::Duration::days(14), &note(now()))
            .await
            .unwrap(),
        "not yet 14 days"
    );
    assert!(
        store
            .cancel_without_brief(other, now(), &note(now()))
            .await
            .unwrap()
    );
    assert_eq!(
        store.order(other).await.unwrap().unwrap().status,
        OrderStatus::Canceled
    );
    assert!(
        !store
            .cancel_without_brief(id, now() + chrono::Duration::days(30), &note(now()))
            .await
            .unwrap(),
        "a started order is never canceled for a missing brief"
    );
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn redelivery_under_review_and_unlimited_revisions(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    document(&pool, DOC, SELLER).await;
    let store = PgOrderStore::new(pool);
    let id = Uuid::from_u128(40);
    let mut unlimited = order(40);
    unlimited.revisions_allowed = crate::domain::marketplace_orders::UNLIMITED_REVISIONS;
    store.insert(&unlimited).await.unwrap();
    store
        .set_paypal_order(id, "PP40", "https://pay.example/PP40")
        .await
        .unwrap();
    store.mark_paid(id, "CAP40", now()).await.unwrap();
    let delivery = |n: u128, sequence: i32| Delivery {
        id: Uuid::from_u128(n),
        sequence,
        message: "cut".into(),
        files: vec![DeliveryFile {
            kind: FileKind::Document,
            ref_id: DOC.into(),
            name: "cut.mp4".into(),
            linked: false,
        }],
        created_at: now(),
    };
    assert_eq!(
        store
            .deliver(id, OrderStatus::InProgress, SELLER, BUYER, &delivery(41, 1))
            .await
            .unwrap(),
        Delivered::Done
    );
    // A new delivery while the first is under review replaces it.
    assert_eq!(
        store
            .deliver(id, OrderStatus::Delivered, SELLER, BUYER, &delivery(42, 2))
            .await
            .unwrap(),
        Delivered::Done
    );
    // No cap: revision after revision is accepted.
    for n in 0..3u128 {
        let revision = Revision {
            id: Uuid::from_u128(50 + n),
            note: "again".into(),
            created_at: now(),
        };
        assert!(store.request_revision(id, BUYER, &revision).await.unwrap());
        let sequence = 3 + i32::try_from(n).unwrap();
        assert_eq!(
            store
                .deliver(
                    id,
                    OrderStatus::InRevision,
                    SELLER,
                    BUYER,
                    &delivery(60 + n, sequence)
                )
                .await
                .unwrap(),
            Delivered::Done
        );
    }
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn auto_completion_and_its_reminder_happen_once_for_the_latest_delivery(pool: PgPool) {
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    document(&pool, DOC, SELLER).await;
    let store = PgOrderStore::new(pool);
    let id = Uuid::from_u128(70);
    store.insert(&order(70)).await.unwrap();
    store
        .set_paypal_order(id, "PP70", "https://pay.example/PP70")
        .await
        .unwrap();
    store.mark_paid(id, "CAP70", now()).await.unwrap();
    let delivered = now();
    let delivery = Delivery {
        id: Uuid::from_u128(71),
        sequence: 1,
        message: "cut".into(),
        files: vec![DeliveryFile {
            kind: FileKind::Document,
            ref_id: DOC.into(),
            name: "cut.mp4".into(),
            linked: false,
        }],
        created_at: delivered,
    };
    store
        .deliver(id, OrderStatus::InProgress, SELLER, BUYER, &delivery)
        .await
        .unwrap();
    let found = store.delivered(delivered, 10).await.unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].delivered_at, Some(delivered));

    // The reminder: once, only to the order's own people, only for this delivery.
    let key = "auto-complete-tomorrow:1";
    assert!(
        !store
            .record_review_notice(id, key, "stranger", delivered, now())
            .await
            .unwrap()
    );
    let older = delivered - chrono::Duration::hours(1);
    assert!(
        !store
            .record_review_notice(id, key, BUYER, older, now())
            .await
            .unwrap()
    );
    assert!(
        store
            .record_review_notice(id, key, BUYER, delivered, now())
            .await
            .unwrap()
    );
    assert!(
        !store
            .record_review_notice(id, key, BUYER, delivered, now())
            .await
            .unwrap()
    );

    let note = Message {
        id: Uuid::from_u128(72),
        author_role: Author::System,
        author_name: "Quewd".into(),
        body: "Completed automatically 3 days after delivery.".into(),
        created_at: delivered + chrono::Duration::days(3),
    };
    // A stale delivery time writes nothing; then exactly one of two
    // concurrent completions wins.
    assert!(!store.auto_complete(id, older, &note).await.unwrap());
    let mut second = note.clone();
    second.id = Uuid::from_u128(73);
    let (a, b) = tokio::join!(
        store.auto_complete(id, delivered, &note),
        store.auto_complete(id, delivered, &second)
    );
    assert_eq!(u8::from(a.unwrap()) + u8::from(b.unwrap()), 1);
    let order = store.order(id).await.unwrap().unwrap();
    assert_eq!(order.status, OrderStatus::Complete);
    assert_eq!(order.auto_completed_at, Some(note.created_at));
    assert!(
        store
            .delivered(note.created_at, 10)
            .await
            .unwrap()
            .is_empty()
    );
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_request_for_more_time_is_answered_once(pool: PgPool) {
    use crate::domain::marketplace_orders::ExtensionOutcome;
    use crate::service::marketplace_orders::Extension;
    account(&pool, BUYER, 1).await;
    account(&pool, SELLER, 2).await;
    let store = PgOrderStore::new(pool.clone());
    let id = Uuid::from_u128(80);
    store.insert(&order(80)).await.unwrap();
    assert!(store.mark_paid(id, "CAP80", now()).await.unwrap());
    let due = store.order(id).await.unwrap().unwrap().due_at.unwrap();
    let request = |n: u128, proposed: DateTime<Utc>| Extension {
        id: Uuid::from_u128(n),
        previous_due_at: due,
        proposed_due_at: proposed,
        reason: "Reshoot".into(),
        requested_at: now(),
        outcome: None,
        decided_at: None,
    };
    let later = due + chrono::Duration::days(2);
    // Only the seller, only a later date, one at a time.
    assert!(
        !store
            .request_extension(id, BUYER, &request(81, later))
            .await
            .unwrap()
    );
    assert!(
        !store
            .request_extension(id, SELLER, &request(81, due))
            .await
            .unwrap()
    );
    assert!(
        store
            .request_extension(id, SELLER, &request(81, later))
            .await
            .unwrap()
    );
    assert!(
        !store
            .request_extension(id, SELLER, &request(82, later))
            .await
            .unwrap()
    );
    // Only the buyer answers; the 48-hour rule waits for its time.
    assert_eq!(
        store
            .end_extension(id, Some(SELLER), ExtensionOutcome::Accepted, now(), now())
            .await
            .unwrap(),
        None
    );
    let before = now() - chrono::Duration::hours(1);
    assert_eq!(
        store
            .end_extension(id, None, ExtensionOutcome::AutoAccepted, before, now())
            .await
            .unwrap(),
        None
    );
    assert_eq!(
        store.unanswered_extensions(now(), 10).await.unwrap().len(),
        1
    );
    // The buyer's answer and the 48-hour rule race: one wins.
    let answer = now() + chrono::Duration::hours(48);
    let (a, b) = tokio::join!(
        store.end_extension(id, Some(BUYER), ExtensionOutcome::Declined, answer, answer),
        store.end_extension(id, None, ExtensionOutcome::AutoAccepted, now(), answer)
    );
    let winners = [a.unwrap(), b.unwrap()];
    assert_eq!(winners.iter().flatten().count(), 1);
    assert_eq!(winners.iter().flatten().next(), Some(&Uuid::from_u128(81)));
    let thread = store.thread(id).await.unwrap();
    assert_eq!(thread.extensions.len(), 1);
    assert!(thread.extensions[0].outcome.is_some());
    let after = store.order(id).await.unwrap().unwrap();
    assert_eq!(after.extension_requested_at, None);
    let expected = match thread.extensions[0].outcome {
        Some(ExtensionOutcome::Declined) => due,
        _ => later,
    };
    assert_eq!(after.due_at, Some(expected));
    assert!(
        store
            .unanswered_extensions(answer, 10)
            .await
            .unwrap()
            .is_empty()
    );
}
