//! Postgres adapter for [`MarketplaceOrderTasks`].

use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::ports::order_task::MarketplaceOrderTasks;

#[cfg(test)]
mod test;

/// Reads and writes `marketplace_order` for task creation.
#[derive(Clone, Debug)]
pub struct PgMarketplaceOrderTasks {
    pool: PgPool,
}

impl PgMarketplaceOrderTasks {
    /// Wraps the pool.
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

impl MarketplaceOrderTasks for PgMarketplaceOrderTasks {
    async fn may_take_task(&self, order_id: Uuid, seller: &str) -> anyhow::Result<bool> {
        // Statuses as in the auth service's LinkTask rule: not before
        // payment, not once canceled or refunded.
        Ok(sqlx::query_scalar!(
            r#"SELECT EXISTS (
                SELECT 1 FROM marketplace_order
                WHERE id = $1 AND seller_user_id = $2 AND task_id IS NULL
                    AND status NOT IN ('awaiting_payment', 'canceled', 'refunded')
            ) AS "may!""#,
            order_id,
            seller,
        )
        .fetch_one(&self.pool)
        .await?)
    }

    async fn put_on_task(
        &self,
        order_id: Uuid,
        seller: &str,
        task_id: &str,
    ) -> anyhow::Result<bool> {
        let done = sqlx::query!(
            r#"UPDATE marketplace_order SET task_id = $3, updated_at = now()
            WHERE id = $1 AND seller_user_id = $2 AND task_id IS NULL
                AND status NOT IN ('awaiting_payment', 'canceled', 'refunded')"#,
            order_id,
            seller,
            task_id,
        )
        .execute(&self.pool)
        .await?;
        Ok(done.rows_affected() == 1)
    }
}
