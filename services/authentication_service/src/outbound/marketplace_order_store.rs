//! Listings and orders in MacroDB (`marketplace_listing`, `marketplace_order`
//! and its thread tables).

use chrono::{DateTime, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::marketplace_orders::{OrderStatus, Package, Role};
use crate::service::marketplace_orders::{
    Delivery, DeliveryFile, Listing, Message, Order, OrderStore, Revision, Thread,
};

#[cfg(test)]
mod test;

/// Most orders one list returns.
const LIST_LIMIT: i64 = 500;

/// A storage failure.
#[derive(Debug, thiserror::Error)]
pub enum OrderStoreError {
    /// The query failed.
    #[error("marketplace order query failed")]
    Query(#[from] sqlx::Error),
    /// A stored value is not one we write.
    #[error("unexpected stored marketplace value: {0}")]
    Corrupt(&'static str),
}

/// MacroDB.
#[derive(Clone)]
pub struct PgOrderStore {
    pool: PgPool,
}

impl PgOrderStore {
    /// The store over `pool`.
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

/// One `marketplace_order` row.
struct OrderRow {
    id: Uuid,
    store_slug: String,
    listing_slug: String,
    title: String,
    package_key: String,
    package_title: String,
    words: Option<i32>,
    amount_cents: i64,
    currency: String,
    buyer_user_id: Option<String>,
    buyer_email: Option<String>,
    buyer_name: String,
    seller_user_id: Option<String>,
    seller_name: String,
    brief: String,
    status: String,
    delivery_days: i32,
    revisions_allowed: i32,
    revisions_used: i32,
    paypal_order_id: Option<String>,
    due_at: Option<DateTime<Utc>>,
    paid_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
}

impl TryFrom<OrderRow> for Order {
    type Error = OrderStoreError;

    fn try_from(row: OrderRow) -> Result<Self, OrderStoreError> {
        Ok(Order {
            status: OrderStatus::parse(&row.status).ok_or(OrderStoreError::Corrupt("status"))?,
            id: row.id,
            store_slug: row.store_slug,
            listing_slug: row.listing_slug,
            title: row.title,
            package_key: row.package_key,
            package_title: row.package_title,
            words: row.words,
            amount_cents: row.amount_cents,
            currency: row.currency,
            buyer_user_id: row.buyer_user_id,
            buyer_email: row.buyer_email,
            buyer_name: row.buyer_name,
            seller_user_id: row.seller_user_id,
            seller_name: row.seller_name,
            brief: row.brief,
            delivery_days: row.delivery_days,
            revisions_allowed: row.revisions_allowed,
            revisions_used: row.revisions_used,
            paypal_order_id: row.paypal_order_id,
            due_at: row.due_at,
            paid_at: row.paid_at,
            created_at: row.created_at,
        })
    }
}

fn role(value: &str) -> Result<Role, OrderStoreError> {
    match value {
        "buyer" => Ok(Role::Buyer),
        "seller" => Ok(Role::Seller),
        _ => Err(OrderStoreError::Corrupt("author_role")),
    }
}

fn role_name(role: Role) -> &'static str {
    match role {
        Role::Buyer => "buyer",
        Role::Seller => "seller",
    }
}

impl OrderStore for PgOrderStore {
    type Error = OrderStoreError;

    async fn listing(
        &self,
        store_slug: &str,
        listing_slug: &str,
    ) -> Result<Option<Listing>, OrderStoreError> {
        let Some(row) = sqlx::query!(
            r#"SELECT store_slug, listing_slug, title, seller_user_id, seller_name, currency, packages
            FROM marketplace_listing
            WHERE store_slug = $1 AND listing_slug = $2 AND active"#,
            store_slug,
            listing_slug,
        )
        .fetch_optional(&self.pool)
        .await?
        else {
            return Ok(None);
        };
        let packages: Vec<Package> = serde_json::from_value(row.packages)
            .map_err(|_| OrderStoreError::Corrupt("packages"))?;
        Ok(Some(Listing {
            store_slug: row.store_slug,
            listing_slug: row.listing_slug,
            title: row.title,
            seller_user_id: row.seller_user_id,
            seller_name: row.seller_name,
            currency: row.currency,
            packages,
        }))
    }

    async fn person(&self, user_id: &str) -> Result<Option<(String, String)>, OrderStoreError> {
        let row = sqlx::query!(
            r#"SELECT u.email AS "email!",
                COALESCE(
                    NULLIF(TRIM(CONCAT_WS(' ', u."firstName", u."lastName")), ''),
                    NULLIF(TRIM(u.name), ''),
                    u.email
                ) AS "name!"
            FROM "User" u
            WHERE u.id = $1"#,
            user_id,
        )
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|row| (row.email, row.name)))
    }

    async fn insert(&self, order: &Order) -> Result<(), OrderStoreError> {
        sqlx::query!(
            r#"INSERT INTO marketplace_order (
                id, store_slug, listing_slug, title, package_key, package_title, words,
                amount_cents, currency, buyer_user_id, buyer_email, buyer_name,
                seller_user_id, seller_name, brief, status, delivery_days,
                revisions_allowed, revisions_used, created_at, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $20)"#,
            order.id,
            order.store_slug,
            order.listing_slug,
            order.title,
            order.package_key,
            order.package_title,
            order.words,
            order.amount_cents,
            order.currency,
            order.buyer_user_id,
            order.buyer_email,
            order.buyer_name,
            order.seller_user_id,
            order.seller_name,
            order.brief,
            order.status.as_str(),
            order.delivery_days,
            order.revisions_allowed,
            order.revisions_used,
            order.created_at,
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn set_paypal_order(&self, id: Uuid, paypal_order_id: &str) -> Result<(), OrderStoreError> {
        sqlx::query!(
            "UPDATE marketplace_order SET paypal_order_id = $2, updated_at = now() WHERE id = $1",
            id,
            paypal_order_id,
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn order(&self, id: Uuid) -> Result<Option<Order>, OrderStoreError> {
        sqlx::query_as!(
            OrderRow,
            r#"SELECT id, store_slug, listing_slug, title, package_key, package_title, words,
                amount_cents, currency, buyer_user_id, buyer_email, buyer_name, seller_user_id,
                seller_name, brief, status, delivery_days, revisions_allowed, revisions_used,
                paypal_order_id, due_at, paid_at, created_at
            FROM marketplace_order WHERE id = $1"#,
            id,
        )
        .fetch_optional(&self.pool)
        .await?
        .map(Order::try_from)
        .transpose()
    }

    async fn by_paypal_order(&self, paypal_order_id: &str) -> Result<Option<Order>, OrderStoreError> {
        sqlx::query_as!(
            OrderRow,
            r#"SELECT id, store_slug, listing_slug, title, package_key, package_title, words,
                amount_cents, currency, buyer_user_id, buyer_email, buyer_name, seller_user_id,
                seller_name, brief, status, delivery_days, revisions_allowed, revisions_used,
                paypal_order_id, due_at, paid_at, created_at
            FROM marketplace_order WHERE paypal_order_id = $1"#,
            paypal_order_id,
        )
        .fetch_optional(&self.pool)
        .await?
        .map(Order::try_from)
        .transpose()
    }

    async fn mark_paid(
        &self,
        id: Uuid,
        capture_id: &str,
        now: DateTime<Utc>,
    ) -> Result<bool, OrderStoreError> {
        let done = sqlx::query!(
            r#"UPDATE marketplace_order
            SET status = 'in_progress', paypal_capture_id = $2, paid_at = $3::timestamptz,
                due_at = $3::timestamptz + make_interval(days => delivery_days),
                updated_at = $3::timestamptz
            WHERE id = $1 AND status IN ('awaiting_payment', 'canceled')
                AND paypal_capture_id IS NULL"#,
            id,
            capture_id,
            now,
        )
        .execute(&self.pool)
        .await?;
        Ok(done.rows_affected() == 1)
    }

    async fn for_person(
        &self,
        user_id: &str,
        email: Option<&str>,
    ) -> Result<Vec<Order>, OrderStoreError> {
        sqlx::query_as!(
            OrderRow,
            r#"SELECT id AS "id!", store_slug AS "store_slug!", listing_slug AS "listing_slug!",
                title AS "title!", package_key AS "package_key!", package_title AS "package_title!",
                words, amount_cents AS "amount_cents!", currency AS "currency!", buyer_user_id,
                buyer_email, buyer_name AS "buyer_name!", seller_user_id, seller_name AS "seller_name!",
                brief AS "brief!", status AS "status!", delivery_days AS "delivery_days!",
                revisions_allowed AS "revisions_allowed!", revisions_used AS "revisions_used!",
                paypal_order_id, due_at, paid_at, created_at AS "created_at!"
            FROM (
                (SELECT * FROM marketplace_order WHERE buyer_user_id = $1
                    ORDER BY created_at DESC LIMIT $3)
                UNION
                (SELECT * FROM marketplace_order WHERE seller_user_id = $1
                    ORDER BY created_at DESC LIMIT $3)
                UNION
                (SELECT * FROM marketplace_order
                    WHERE buyer_user_id IS NULL AND lower(buyer_email) = lower($2)
                    ORDER BY created_at DESC LIMIT $3)
            ) mine
            ORDER BY created_at DESC, id DESC
            LIMIT $3"#,
            user_id,
            email,
            LIST_LIMIT,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(Order::try_from)
        .collect()
    }

    async fn thread(&self, id: Uuid) -> Result<Thread, OrderStoreError> {
        let messages = sqlx::query!(
            r#"SELECT id, author_role, author_name, body, created_at
            FROM marketplace_order_message WHERE order_id = $1
            ORDER BY created_at, id"#,
            id,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(|row| {
            Ok(Message {
                id: row.id,
                author_role: role(&row.author_role)?,
                author_name: row.author_name,
                body: row.body,
                created_at: row.created_at,
            })
        })
        .collect::<Result<Vec<_>, OrderStoreError>>()?;
        let deliveries = sqlx::query!(
            r#"SELECT id, sequence, message, files, created_at
            FROM marketplace_order_delivery WHERE order_id = $1
            ORDER BY sequence"#,
            id,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(|row| {
            let files: Vec<DeliveryFile> = serde_json::from_value(row.files)
                .map_err(|_| OrderStoreError::Corrupt("files"))?;
            Ok(Delivery {
                id: row.id,
                sequence: row.sequence,
                message: row.message,
                files,
                created_at: row.created_at,
            })
        })
        .collect::<Result<Vec<_>, OrderStoreError>>()?;
        let revisions = sqlx::query!(
            r#"SELECT id, note, created_at
            FROM marketplace_order_revision WHERE order_id = $1
            ORDER BY created_at, id"#,
            id,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(|row| Revision {
            id: row.id,
            note: row.note,
            created_at: row.created_at,
        })
        .collect();
        Ok(Thread {
            messages,
            deliveries,
            revisions,
        })
    }

    async fn add_message(
        &self,
        id: Uuid,
        author_user_id: &str,
        message: &Message,
    ) -> Result<(), OrderStoreError> {
        sqlx::query!(
            r#"INSERT INTO marketplace_order_message
                (id, order_id, author_user_id, author_role, author_name, body, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7)"#,
            message.id,
            id,
            author_user_id,
            role_name(message.author_role),
            message.author_name,
            message.body,
            message.created_at,
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn deliver(
        &self,
        id: Uuid,
        from: OrderStatus,
        by_user_id: &str,
        delivery: &Delivery,
    ) -> Result<bool, OrderStoreError> {
        let files = serde_json::to_value(&delivery.files)
            .map_err(|_| OrderStoreError::Corrupt("files"))?;
        let mut tx = self.pool.begin().await?;
        let moved = sqlx::query!(
            r#"UPDATE marketplace_order
            SET status = 'delivered', delivered_at = $3, updated_at = $3
            WHERE id = $1 AND status = $2"#,
            id,
            from.as_str(),
            delivery.created_at,
        )
        .execute(&mut *tx)
        .await?;
        if moved.rows_affected() != 1 {
            return Ok(false);
        }
        sqlx::query!(
            r#"INSERT INTO marketplace_order_delivery
                (id, order_id, sequence, message, files, created_by_user_id, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7)"#,
            delivery.id,
            id,
            delivery.sequence,
            delivery.message,
            files,
            by_user_id,
            delivery.created_at,
        )
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(true)
    }

    async fn request_revision(
        &self,
        id: Uuid,
        by_user_id: &str,
        revision: &Revision,
    ) -> Result<bool, OrderStoreError> {
        let mut tx = self.pool.begin().await?;
        let moved = sqlx::query!(
            r#"UPDATE marketplace_order
            SET status = 'in_revision', revisions_used = revisions_used + 1, updated_at = $2
            WHERE id = $1 AND status = 'delivered' AND revisions_used < revisions_allowed"#,
            id,
            revision.created_at,
        )
        .execute(&mut *tx)
        .await?;
        if moved.rows_affected() != 1 {
            return Ok(false);
        }
        sqlx::query!(
            r#"INSERT INTO marketplace_order_revision
                (id, order_id, note, requested_by_user_id, created_at)
            VALUES ($1, $2, $3, $4, $5)"#,
            revision.id,
            id,
            revision.note,
            by_user_id,
            revision.created_at,
        )
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(true)
    }

    async fn set_status(
        &self,
        id: Uuid,
        from: OrderStatus,
        to: OrderStatus,
        now: DateTime<Utc>,
    ) -> Result<bool, OrderStoreError> {
        let done = sqlx::query!(
            r#"UPDATE marketplace_order
            SET status = $3,
                completed_at = CASE WHEN $3 = 'complete' THEN $4 ELSE completed_at END,
                updated_at = $4
            WHERE id = $1 AND status = $2"#,
            id,
            from.as_str(),
            to.as_str(),
            now,
        )
        .execute(&self.pool)
        .await?;
        Ok(done.rows_affected() == 1)
    }
}
