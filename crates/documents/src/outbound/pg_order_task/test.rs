use quewd_db_migrator::QUEWD_DB_MIGRATIONS;

use super::*;

const SELLER: &str = "macro|user@user.example.com";
const OTHER: &str = "macro|teammate1@user.com";

async fn order(pool: &PgPool, n: u128, status: &str) -> Uuid {
    let id = Uuid::from_u128(n);
    let capture = (status != "awaiting_payment").then(|| format!("CAP{n}"));
    sqlx::query!(
        r#"INSERT INTO marketplace_order (id, store_slug, listing_slug, title, package_key,
            package_title, amount_cents, currency, buyer_name, seller_user_id, seller_name,
            status, paypal_capture_id)
        VALUES ($1, 's', 'l', 'Order', 'tier-1', 'Basic', 100, 'USD', 'Buyer', $2, 'Seller',
            $3, $4)"#,
        id,
        SELLER,
        status,
        capture,
    )
    .execute(pool)
    .await
    .unwrap();
    id
}

/// Must not break: an order goes on a new task only for its own seller, only
/// once paid and open, and only while it is on no task.
#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("documents_test_data"))
)]
async fn only_the_seller_puts_an_open_paid_order_on_one_task(pool: PgPool) {
    let orders = PgMarketplaceOrderTasks::new(pool.clone());
    let waiting = order(&pool, 1, "awaiting_requirements").await;
    let unpaid = order(&pool, 2, "awaiting_payment").await;
    let canceled = order(&pool, 3, "canceled").await;

    assert!(orders.may_take_task(waiting, SELLER).await.unwrap());
    assert!(!orders.may_take_task(waiting, OTHER).await.unwrap());
    assert!(!orders.may_take_task(unpaid, SELLER).await.unwrap());
    assert!(!orders.may_take_task(canceled, SELLER).await.unwrap());
    assert!(
        !orders
            .may_take_task(Uuid::from_u128(9), SELLER)
            .await
            .unwrap()
    );

    assert!(!orders.put_on_task(waiting, OTHER, "task-x").await.unwrap());
    assert!(!orders.put_on_task(unpaid, SELLER, "task-x").await.unwrap());
    assert!(orders.put_on_task(waiting, SELLER, "task-1").await.unwrap());
    // On a task now: no second task.
    assert!(!orders.may_take_task(waiting, SELLER).await.unwrap());
    assert!(!orders.put_on_task(waiting, SELLER, "task-2").await.unwrap());
    let task = sqlx::query_scalar!(
        "SELECT task_id FROM marketplace_order WHERE id = $1",
        waiting
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(task.as_deref(), Some("task-1"));
}
