//! Listings and orders in QuewdDB (`marketplace_listing`, `marketplace_order`
//! and its thread tables).

use chrono::{DateTime, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::marketplace_orders::{
    Author, ExtensionOutcome, MANUAL_REMINDER_KEY, OrderStatus, Package,
};
use crate::service::marketplace_orders::{
    Delivered, Delivery, DeliveryFile, Extension, FileKind, Linked, Listing, Message, Order,
    OrderStore, Person, Reminded, Revision, Thread,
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
    /// Granting the buyer access failed.
    #[error("sharing a delivery with the buyer failed")]
    Share(#[source] anyhow::Error),
    /// A stored value is not one we write.
    #[error("unexpected stored marketplace value: {0}")]
    Corrupt(&'static str),
}

/// QuewdDB.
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
    paypal_approve_url: Option<String>,
    paypal_capture_id: Option<String>,
    due_at: Option<DateTime<Utc>>,
    paid_at: Option<DateTime<Utc>>,
    requirements_submitted_at: Option<DateTime<Utc>>,
    requirements_reminded_at: Option<DateTime<Utc>>,
    requirements_skipped_at: Option<DateTime<Utc>>,
    delivered_at: Option<DateTime<Utc>>,
    auto_completed_at: Option<DateTime<Utc>>,
    extension_requested_at: Option<DateTime<Utc>>,
    extension_due_at: Option<DateTime<Utc>>,
    extension_reason: Option<String>,
    task_id: Option<String>,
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
            paypal_approve_url: row.paypal_approve_url,
            paypal_capture_id: row.paypal_capture_id,
            due_at: row.due_at,
            paid_at: row.paid_at,
            requirements_submitted_at: row.requirements_submitted_at,
            requirements_reminded_at: row.requirements_reminded_at,
            requirements_skipped_at: row.requirements_skipped_at,
            delivered_at: row.delivered_at,
            auto_completed_at: row.auto_completed_at,
            extension_requested_at: row.extension_requested_at,
            extension_due_at: row.extension_due_at,
            extension_reason: row.extension_reason,
            task_id: row.task_id,
            created_at: row.created_at,
        })
    }
}

fn author(value: &str) -> Result<Author, OrderStoreError> {
    match value {
        "buyer" => Ok(Author::Buyer),
        "seller" => Ok(Author::Seller),
        "system" => Ok(Author::System),
        _ => Err(OrderStoreError::Corrupt("author_role")),
    }
}

fn author_name(author: Author) -> &'static str {
    match author {
        Author::Buyer => "buyer",
        Author::Seller => "seller",
        Author::System => "system",
    }
}

/// Add `message` to an order's thread inside `tx`.
async fn insert_message(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: Uuid,
    author_user_id: Option<&str>,
    message: &Message,
) -> Result<(), OrderStoreError> {
    sqlx::query!(
        r#"INSERT INTO marketplace_order_message
            (id, order_id, author_user_id, author_role, author_name, body, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)"#,
        message.id,
        id,
        author_user_id,
        author_name(message.author_role),
        message.author_name,
        message.body,
        message.created_at,
    )
    .execute(&mut **tx)
    .await?;
    Ok(())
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

    async fn person(&self, user_id: &str) -> Result<Option<Person>, OrderStoreError> {
        let row = sqlx::query!(
            r#"SELECT u.email AS "email!",
                COALESCE(
                    NULLIF(TRIM(CONCAT_WS(' ', u."firstName", u."lastName")), ''),
                    NULLIF(TRIM(u.name), ''),
                    u.email
                ) AS "name!",
                EXISTS (
                    SELECT 1 FROM macro_user_email_verification v
                    WHERE v.macro_user_id = u.macro_user_id
                        AND lower(v.email) = lower(u.email) AND v.is_verified
                ) AS "email_verified!"
            FROM "User" u
            WHERE u.id = $1"#,
            user_id,
        )
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|row| Person {
            email: row.email,
            name: row.name,
            email_verified: row.email_verified,
        }))
    }

    async fn claim(&self, user_id: &str, email: &str) -> Result<u64, OrderStoreError> {
        let done = sqlx::query!(
            r#"UPDATE marketplace_order SET buyer_user_id = $1, updated_at = now()
            WHERE buyer_user_id IS NULL AND lower(buyer_email) = lower($2)"#,
            user_id,
            email,
        )
        .execute(&self.pool)
        .await?;
        Ok(done.rows_affected())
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

    async fn set_paypal_order(
        &self,
        id: Uuid,
        paypal_order_id: &str,
        approve_url: &str,
    ) -> Result<(), OrderStoreError> {
        sqlx::query!(
            r#"UPDATE marketplace_order
            SET paypal_order_id = $2, paypal_approve_url = $3, updated_at = now()
            WHERE id = $1"#,
            id,
            paypal_order_id,
            approve_url,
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
                paypal_order_id, paypal_approve_url, paypal_capture_id, due_at, paid_at,
                requirements_submitted_at, requirements_reminded_at,
                requirements_skipped_at, delivered_at, auto_completed_at,
                extension_requested_at, extension_due_at, extension_reason, task_id, created_at
            FROM marketplace_order WHERE id = $1"#,
            id,
        )
        .fetch_optional(&self.pool)
        .await?
        .map(Order::try_from)
        .transpose()
    }

    async fn by_paypal_order(
        &self,
        paypal_order_id: &str,
    ) -> Result<Option<Order>, OrderStoreError> {
        sqlx::query_as!(
            OrderRow,
            r#"SELECT id, store_slug, listing_slug, title, package_key, package_title, words,
                amount_cents, currency, buyer_user_id, buyer_email, buyer_name, seller_user_id,
                seller_name, brief, status, delivery_days, revisions_allowed, revisions_used,
                paypal_order_id, paypal_approve_url, paypal_capture_id, due_at, paid_at,
                requirements_submitted_at, requirements_reminded_at,
                requirements_skipped_at, delivered_at, auto_completed_at,
                extension_requested_at, extension_due_at, extension_reason, task_id, created_at
            FROM marketplace_order WHERE paypal_order_id = $1"#,
            paypal_order_id,
        )
        .fetch_optional(&self.pool)
        .await?
        .map(Order::try_from)
        .transpose()
    }

    async fn by_capture(&self, capture_id: &str) -> Result<Option<Order>, OrderStoreError> {
        sqlx::query_as!(
            OrderRow,
            r#"SELECT id, store_slug, listing_slug, title, package_key, package_title, words,
                amount_cents, currency, buyer_user_id, buyer_email, buyer_name, seller_user_id,
                seller_name, brief, status, delivery_days, revisions_allowed, revisions_used,
                paypal_order_id, paypal_approve_url, paypal_capture_id, due_at, paid_at,
                requirements_submitted_at, requirements_reminded_at,
                requirements_skipped_at, delivered_at, auto_completed_at,
                extension_requested_at, extension_due_at, extension_reason, task_id, created_at
            FROM marketplace_order WHERE paypal_capture_id = $1"#,
            capture_id,
        )
        .fetch_optional(&self.pool)
        .await?
        .map(Order::try_from)
        .transpose()
    }

    async fn mark_refunded(&self, id: Uuid, now: DateTime<Utc>) -> Result<bool, OrderStoreError> {
        let done = sqlx::query!(
            r#"UPDATE marketplace_order
            SET status = 'refunded', refunded_at = $2, updated_at = $2
            WHERE id = $1 AND paypal_capture_id IS NOT NULL AND status <> 'refunded'"#,
            id,
            now,
        )
        .execute(&self.pool)
        .await?;
        Ok(done.rows_affected() == 1)
    }

    async fn mark_paid(
        &self,
        id: Uuid,
        capture_id: &str,
        now: DateTime<Utc>,
    ) -> Result<bool, OrderStoreError> {
        let done = sqlx::query!(
            r#"UPDATE marketplace_order
            SET status = CASE WHEN brief ~ '^[[:space:]]*$' THEN 'awaiting_requirements'
                    ELSE 'in_progress' END,
                paypal_capture_id = $2, paid_at = $3::timestamptz,
                -- No brief, no clock: it starts when the requirements arrive.
                due_at = CASE WHEN brief ~ '^[[:space:]]*$' THEN NULL
                    ELSE $3::timestamptz + make_interval(days => delivery_days) END,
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

    async fn for_person(&self, user_id: &str) -> Result<Vec<Order>, OrderStoreError> {
        Ok(sqlx::query_as!(
            OrderRow,
            r#"SELECT id AS "id!", store_slug AS "store_slug!", listing_slug AS "listing_slug!",
                title AS "title!", package_key AS "package_key!", package_title AS "package_title!",
                words, amount_cents AS "amount_cents!", currency AS "currency!", buyer_user_id,
                buyer_email, buyer_name AS "buyer_name!", seller_user_id, seller_name AS "seller_name!",
                brief AS "brief!", status AS "status!", delivery_days AS "delivery_days!",
                revisions_allowed AS "revisions_allowed!", revisions_used AS "revisions_used!",
                paypal_order_id, paypal_approve_url, paypal_capture_id, due_at, paid_at,
                requirements_submitted_at, requirements_reminded_at,
                requirements_skipped_at, delivered_at, auto_completed_at,
                extension_requested_at, extension_due_at, extension_reason, task_id, created_at AS "created_at!"
            FROM (
                (SELECT * FROM marketplace_order WHERE buyer_user_id = $1
                    ORDER BY created_at DESC LIMIT $2)
                UNION
                (SELECT * FROM marketplace_order WHERE seller_user_id = $1
                    ORDER BY created_at DESC LIMIT $2)
            ) mine
            ORDER BY created_at DESC, id DESC
            LIMIT $2"#,
            user_id,
            LIST_LIMIT,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        // One row this release cannot read (a status from a newer release,
        // say) leaves the rest of the list readable.
        .filter_map(|row| {
            let id = row.id;
            Order::try_from(row)
                .inspect_err(|error| {
                    tracing::warn!(order_id = %id, ?error, "skipping an unreadable order in the list");
                })
                .ok()
        })
        .collect::<Vec<_>>())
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
                author_role: author(&row.author_role)?,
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
            let files: Vec<DeliveryFile> =
                serde_json::from_value(row.files).map_err(|_| OrderStoreError::Corrupt("files"))?;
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
        let extensions = sqlx::query!(
            r#"SELECT id, previous_due_at, proposed_due_at, reason, requested_at, outcome, decided_at
            FROM marketplace_order_extension WHERE order_id = $1
            ORDER BY requested_at, id"#,
            id,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(|row| {
            let outcome = match row.outcome.as_deref() {
                None => None,
                Some(value) => Some(
                    ExtensionOutcome::parse(value).ok_or(OrderStoreError::Corrupt("outcome"))?,
                ),
            };
            Ok(Extension {
                id: row.id,
                previous_due_at: row.previous_due_at,
                proposed_due_at: row.proposed_due_at,
                reason: row.reason,
                requested_at: row.requested_at,
                outcome,
                decided_at: row.decided_at,
            })
        })
        .collect::<Result<Vec<_>, OrderStoreError>>()?;
        Ok(Thread {
            messages,
            deliveries,
            revisions,
            extensions,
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
            author_name(message.author_role),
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
        buyer_user_id: &str,
        delivery: &Delivery,
    ) -> Result<Delivered, OrderStoreError> {
        let files =
            serde_json::to_value(&delivery.files).map_err(|_| OrderStoreError::Corrupt("files"))?;
        let mut documents: Vec<String> = delivery
            .files
            .iter()
            .filter(|file| file.kind == FileKind::Document)
            .map(|file| file.ref_id.clone())
            .collect();
        documents.sort();
        documents.dedup();
        let mut tx = self.pool.begin().await?;
        // Only the seller's own live documents are handed over.
        let owned = sqlx::query_scalar!(
            r#"SELECT count(*) AS "count!" FROM "Document"
            WHERE id = ANY($1) AND owner = $2 AND "deletedAt" IS NULL"#,
            &documents,
            by_user_id,
        )
        .fetch_one(&mut *tx)
        .await?;
        if usize::try_from(owned).ok() != Some(documents.len()) {
            return Ok(Delivered::NotSellersFiles);
        }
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
            return Ok(Delivered::StatusChanged);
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
        // The buyer may view what was delivered, and only that: written in the
        // same transaction, so nothing is shared unless the delivery stands.
        let buyer = quewd_user_id::user_id::QuewdUserIdStr::parse_from_str(buyer_user_id)
            .map_err(|_| OrderStoreError::Corrupt("buyer_user_id"))?;
        for document in &documents {
            let entity_id = quewd_uuid::string_to_uuid(document)
                .map_err(|_| OrderStoreError::Corrupt("document id"))?;
            entity_access_db_utils::upsert_user_entity_access_bulk(
                &mut tx,
                std::slice::from_ref(&buyer),
                &entity_id,
                entity_access_db_utils::EntityType::Document,
                entity_access_db_utils::AccessLevel::View,
            )
            .await
            .map_err(OrderStoreError::Share)?;
        }
        tx.commit().await?;
        Ok(Delivered::Done)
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
            WHERE id = $1 AND status = 'delivered'
              AND (revisions_allowed < 0 OR revisions_used < revisions_allowed)"#,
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

    async fn submit_requirements(
        &self,
        id: Uuid,
        brief: &str,
        now: DateTime<Utc>,
    ) -> Result<bool, OrderStoreError> {
        let done = sqlx::query!(
            r#"UPDATE marketplace_order
            SET status = 'in_progress', brief = $2, requirements_submitted_at = $3::timestamptz,
                due_at = $3::timestamptz + make_interval(days => delivery_days),
                updated_at = $3::timestamptz
            WHERE id = $1 AND status = 'awaiting_requirements'"#,
            id,
            brief,
            now,
        )
        .execute(&self.pool)
        .await?;
        Ok(done.rows_affected() == 1)
    }

    async fn link_task(
        &self,
        id: Uuid,
        seller_user_id: &str,
        task_id: &str,
    ) -> Result<Linked, OrderStoreError> {
        let mut tx = self.pool.begin().await?;
        let owned = sqlx::query_scalar!(
            r#"SELECT EXISTS (
                SELECT 1 FROM "Document" d
                JOIN document_sub_type t
                    ON t.document_id = d.id AND t.sub_type = 'task'
                WHERE d.id = $1 AND d.owner = $2 AND d."deletedAt" IS NULL
            ) AS "owned!""#,
            task_id,
            seller_user_id,
        )
        .fetch_one(&mut *tx)
        .await?;
        if !owned {
            return Ok(Linked::NotSellersTask);
        }
        // Once on a task, an order stays there; a task carries one order
        // (unique index), so a task already carrying another is taken.
        let linked = sqlx::query!(
            r#"UPDATE marketplace_order SET task_id = $3, updated_at = now()
            WHERE id = $1 AND seller_user_id = $2
                AND (task_id IS NULL OR task_id = $3)
                AND NOT EXISTS (
                    SELECT 1 FROM marketplace_order other
                    WHERE other.task_id = $3 AND other.id <> $1
                )"#,
            id,
            seller_user_id,
            task_id,
        )
        .execute(&mut *tx)
        .await;
        match linked {
            Ok(done) if done.rows_affected() == 1 => {
                tx.commit().await?;
                Ok(Linked::Done)
            }
            Ok(_) => Ok(Linked::Taken),
            // A racing link took the task first (the transaction rolls back).
            Err(sqlx::Error::Database(error)) if error.is_unique_violation() => Ok(Linked::Taken),
            Err(error) => Err(error.into()),
        }
    }

    async fn remind_requirements(
        &self,
        id: Uuid,
        seller_user_id: &str,
        message: &Message,
    ) -> Result<Reminded, OrderStoreError> {
        let mut tx = self.pool.begin().await?;
        // Only the order's seller, only while it waits; the row lock keeps a
        // concurrent skip or submit from slipping in between.
        let Some(order) = sqlx::query!(
            r#"SELECT buyer_user_id FROM marketplace_order
            WHERE id = $1 AND seller_user_id = $2 AND status = 'awaiting_requirements'
            FOR UPDATE"#,
            id,
            seller_user_id,
        )
        .fetch_optional(&mut *tx)
        .await?
        else {
            return Ok(Reminded::NotWaiting);
        };
        // Once per order: the first insert wins; a second press, a replayed
        // request or a concurrent one finds the row and sends nothing.
        let recorded = sqlx::query!(
            r#"INSERT INTO marketplace_order_notice (order_id, key, recipient_user_id, created_at)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (order_id, key) DO NOTHING"#,
            id,
            MANUAL_REMINDER_KEY,
            order.buyer_user_id,
            message.created_at,
        )
        .execute(&mut *tx)
        .await?;
        if recorded.rows_affected() != 1 {
            return Ok(Reminded::AlreadySent);
        }
        sqlx::query!(
            r#"UPDATE marketplace_order SET requirements_reminded_at = $2, updated_at = $2
            WHERE id = $1"#,
            id,
            message.created_at,
        )
        .execute(&mut *tx)
        .await?;
        insert_message(&mut tx, id, Some(seller_user_id), message).await?;
        tx.commit().await?;
        Ok(Reminded::Sent {
            buyer_user_id: order.buyer_user_id,
        })
    }

    async fn skip_requirements(
        &self,
        id: Uuid,
        seller_user_id: &str,
        note: &Message,
    ) -> Result<bool, OrderStoreError> {
        let mut tx = self.pool.begin().await?;
        let started = sqlx::query!(
            r#"UPDATE marketplace_order
            SET status = 'in_progress', requirements_skipped_at = $3::timestamptz,
                due_at = $3::timestamptz + make_interval(days => delivery_days),
                updated_at = $3::timestamptz
            WHERE id = $1 AND seller_user_id = $2 AND status = 'awaiting_requirements'"#,
            id,
            seller_user_id,
            note.created_at,
        )
        .execute(&mut *tx)
        .await?;
        if started.rows_affected() != 1 {
            return Ok(false);
        }
        insert_message(&mut tx, id, None, note).await?;
        tx.commit().await?;
        Ok(true)
    }

    async fn record_notice(
        &self,
        id: Uuid,
        key: &str,
        recipient_user_id: &str,
        now: DateTime<Utc>,
    ) -> Result<bool, OrderStoreError> {
        let recorded = sqlx::query!(
            r#"INSERT INTO marketplace_order_notice (order_id, key, recipient_user_id, created_at)
            SELECT id, $2, $3, $4 FROM marketplace_order
            WHERE id = $1 AND status = 'awaiting_requirements'
                AND $3 IN (buyer_user_id, seller_user_id)
            ON CONFLICT (order_id, key) DO NOTHING"#,
            id,
            key,
            recipient_user_id,
            now,
        )
        .execute(&self.pool)
        .await?;
        Ok(recorded.rows_affected() == 1)
    }

    async fn delivered(
        &self,
        delivered_to: DateTime<Utc>,
        limit: i64,
    ) -> Result<Vec<Order>, OrderStoreError> {
        sqlx::query_as!(
            OrderRow,
            r#"SELECT id, store_slug, listing_slug, title, package_key, package_title, words,
                amount_cents, currency, buyer_user_id, buyer_email, buyer_name, seller_user_id,
                seller_name, brief, status, delivery_days, revisions_allowed, revisions_used,
                paypal_order_id, paypal_approve_url, paypal_capture_id, due_at, paid_at,
                requirements_submitted_at, requirements_reminded_at,
                requirements_skipped_at, delivered_at, auto_completed_at,
                extension_requested_at, extension_due_at, extension_reason, task_id, created_at
            FROM marketplace_order
            WHERE status = 'delivered' AND delivered_at <= $1
            ORDER BY delivered_at, id
            LIMIT $2"#,
            delivered_to,
            limit,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(Order::try_from)
        .collect()
    }

    async fn record_review_notice(
        &self,
        id: Uuid,
        key: &str,
        recipient_user_id: &str,
        delivered_at: DateTime<Utc>,
        now: DateTime<Utc>,
    ) -> Result<bool, OrderStoreError> {
        let recorded = sqlx::query!(
            r#"INSERT INTO marketplace_order_notice (order_id, key, recipient_user_id, created_at)
            SELECT id, $2, $3, $5 FROM marketplace_order
            WHERE id = $1 AND status = 'delivered' AND delivered_at = $4
                AND $3 IN (buyer_user_id, seller_user_id)
            ON CONFLICT (order_id, key) DO NOTHING"#,
            id,
            key,
            recipient_user_id,
            delivered_at,
            now,
        )
        .execute(&self.pool)
        .await?;
        Ok(recorded.rows_affected() == 1)
    }

    async fn auto_complete(
        &self,
        id: Uuid,
        delivered_at: DateTime<Utc>,
        note: &Message,
    ) -> Result<bool, OrderStoreError> {
        let mut tx = self.pool.begin().await?;
        let moved = sqlx::query!(
            r#"UPDATE marketplace_order
            SET status = 'complete', auto_completed_at = $3, updated_at = $3
            WHERE id = $1 AND status = 'delivered' AND delivered_at = $2"#,
            id,
            delivered_at,
            note.created_at,
        )
        .execute(&mut *tx)
        .await?;
        if moved.rows_affected() != 1 {
            return Ok(false);
        }
        insert_message(&mut tx, id, None, note).await?;
        tx.commit().await?;
        Ok(true)
    }

    async fn request_extension(
        &self,
        id: Uuid,
        seller_user_id: &str,
        request: &Extension,
    ) -> Result<bool, OrderStoreError> {
        let mut tx = self.pool.begin().await?;
        let previous = sqlx::query_scalar!(
            // The update leaves due_at alone, so it returns the current date.
            r#"UPDATE marketplace_order
            SET extension_requested_at = $3, extension_due_at = $4, extension_reason = $5,
                updated_at = $3
            WHERE id = $1 AND seller_user_id = $2
                AND status IN ('in_progress', 'in_revision')
                AND due_at IS NOT NULL AND $4 > due_at
                AND extension_requested_at IS NULL
            RETURNING due_at AS "due_at!""#,
            id,
            seller_user_id,
            request.requested_at,
            request.proposed_due_at,
            request.reason,
        )
        .fetch_optional(&mut *tx)
        .await?;
        let Some(previous) = previous else {
            return Ok(false);
        };
        sqlx::query!(
            r#"INSERT INTO marketplace_order_extension
                (id, order_id, previous_due_at, proposed_due_at, reason, requested_at)
            VALUES ($1, $2, $3, $4, $5, $6)"#,
            request.id,
            id,
            previous,
            request.proposed_due_at,
            request.reason,
            request.requested_at,
        )
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(true)
    }

    async fn end_extension(
        &self,
        id: Uuid,
        by_buyer: Option<&str>,
        outcome: ExtensionOutcome,
        requested_before: DateTime<Utc>,
        now: DateTime<Utc>,
    ) -> Result<Option<Uuid>, OrderStoreError> {
        let accept = outcome != ExtensionOutcome::Declined;
        let mut tx = self.pool.begin().await?;
        let ended = sqlx::query_scalar!(
            r#"UPDATE marketplace_order
            SET due_at = CASE WHEN $3 AND extension_due_at > due_at THEN extension_due_at ELSE due_at END,
                extension_requested_at = NULL, extension_due_at = NULL, extension_reason = NULL,
                updated_at = $5
            WHERE id = $1 AND extension_requested_at IS NOT NULL
                AND extension_requested_at <= $4
                AND status IN ('in_progress', 'in_revision', 'delivered')
                AND ($2::text IS NULL OR buyer_user_id = $2)
            RETURNING id"#,
            id,
            by_buyer,
            accept,
            requested_before,
            now,
        )
        .fetch_optional(&mut *tx)
        .await?;
        if ended.is_none() {
            return Ok(None);
        }
        let request = sqlx::query_scalar!(
            r#"UPDATE marketplace_order_extension SET outcome = $2, decided_at = $3
            WHERE order_id = $1 AND outcome IS NULL
            RETURNING id"#,
            id,
            outcome.as_str(),
            now,
        )
        .fetch_optional(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(request)
    }

    async fn unanswered_extensions(
        &self,
        requested_before: DateTime<Utc>,
        limit: i64,
    ) -> Result<Vec<Order>, OrderStoreError> {
        sqlx::query_as!(
            OrderRow,
            r#"SELECT id, store_slug, listing_slug, title, package_key, package_title, words,
                amount_cents, currency, buyer_user_id, buyer_email, buyer_name, seller_user_id,
                seller_name, brief, status, delivery_days, revisions_allowed, revisions_used,
                paypal_order_id, paypal_approve_url, paypal_capture_id, due_at, paid_at,
                requirements_submitted_at, requirements_reminded_at,
                requirements_skipped_at, delivered_at, auto_completed_at,
                extension_requested_at, extension_due_at, extension_reason, task_id, created_at
            FROM marketplace_order
            WHERE extension_requested_at IS NOT NULL AND extension_requested_at <= $1
                AND status IN ('in_progress', 'in_revision', 'delivered')
            ORDER BY extension_requested_at, id
            LIMIT $2"#,
            requested_before,
            limit,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(Order::try_from)
        .collect()
    }

    async fn awaiting_requirements(
        &self,
        paid_from: DateTime<Utc>,
        paid_to: DateTime<Utc>,
        limit: i64,
    ) -> Result<Vec<Order>, OrderStoreError> {
        Ok(sqlx::query_as!(
            OrderRow,
            r#"SELECT id, store_slug, listing_slug, title, package_key, package_title, words,
                amount_cents, currency, buyer_user_id, buyer_email, buyer_name, seller_user_id,
                seller_name, brief, status, delivery_days, revisions_allowed, revisions_used,
                paypal_order_id, paypal_approve_url, paypal_capture_id, due_at, paid_at,
                requirements_submitted_at, requirements_reminded_at,
                requirements_skipped_at, delivered_at, auto_completed_at,
                extension_requested_at, extension_due_at, extension_reason, task_id, created_at
            FROM marketplace_order
            WHERE status = 'awaiting_requirements' AND paid_at >= $1 AND paid_at <= $2
            ORDER BY paid_at, id
            LIMIT $3"#,
            paid_from,
            paid_to,
            limit,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .filter_map(|row| {
            let id = row.id;
            Order::try_from(row)
                .inspect_err(|error| {
                    tracing::warn!(order_id = %id, ?error, "skipping an unreadable order in the reminder sweep");
                })
                .ok()
        })
        .collect())
    }

    async fn cancel_without_brief(
        &self,
        id: Uuid,
        paid_before: DateTime<Utc>,
        note: &Message,
    ) -> Result<bool, OrderStoreError> {
        let mut tx = self.pool.begin().await?;
        let canceled = sqlx::query!(
            r#"UPDATE marketplace_order SET status = 'canceled', updated_at = $3
            WHERE id = $1 AND status = 'awaiting_requirements'
                AND requirements_skipped_at IS NULL AND paid_at <= $2"#,
            id,
            paid_before,
            note.created_at,
        )
        .execute(&mut *tx)
        .await?;
        if canceled.rows_affected() != 1 {
            return Ok(false);
        }
        insert_message(&mut tx, id, None, note).await?;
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
            WHERE id = $1 AND status = $2
                AND ($3 <> 'canceled' OR paypal_capture_id IS NULL)"#,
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
