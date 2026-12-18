//! PayPal subscriptions we created (`paypal_subscription`), and the
//! subscriber-side effects of their state: roles and the used-trial flag.

use std::sync::Arc;

use chrono::{DateTime, Utc};
use quewd_user_id::user_id::MacroUserIdStr;
use roles_and_permissions::domain::model::{ProductTier, SubscriptionStatus as RoleStatus};
use roles_and_permissions::domain::port::UserRolesAndPermissionsService;
use sqlx::PgPool;
use teams::domain::model::SeatPlan;
use teams::domain::team_repo::TeamService;

use crate::domain::paypal_subscriptions::{PayPalStatus, StoredSubscription};
use crate::outbound::stripe_identity::PgStripeIdentity;
use crate::service::paypal_billing::{PayPalStore, SubscriberAccess};
use crate::service::subscription_checkout::SubscriptionHistory;

#[cfg(test)]
mod test;

/// A storage failure.
#[derive(Debug, thiserror::Error)]
pub enum PayPalStoreError {
    /// The query failed.
    #[error("paypal subscription query failed")]
    Query(#[from] sqlx::Error),
    /// A stored status is not one PayPal has.
    #[error("unknown stored paypal status")]
    UnknownStatus,
    /// A stored quantity is out of range.
    #[error("stored paypal quantity out of range")]
    BadQuantity,
}

/// One account's billing lock: this process's lock for the account, then a
/// transaction holding an advisory lock (for the other processes).
/// Dropping it rolls the transaction back at once, which releases the lock
/// (a merely dropped transaction would hold it until its connection is
/// next used).
pub struct AccountLock(
    Option<sqlx::Transaction<'static, sqlx::Postgres>>,
    #[allow(dead_code, reason = "held until the lock is dropped")] tokio::sync::OwnedMutexGuard<()>,
);

impl Drop for AccountLock {
    fn drop(&mut self) {
        if let Some(tx) = self.0.take()
            && let Ok(runtime) = tokio::runtime::Handle::try_current()
        {
            runtime.spawn(async move {
                if let Err(error) = tx.rollback().await {
                    tracing::warn!(error = %error, "paypal account lock release failed");
                }
            });
        }
    }
}

/// `paypal_subscription` in MacroDB.
#[derive(Clone)]
pub struct PgPayPalStore {
    pool: PgPool,
    /// Per-account locks within this process. Requests for one account
    /// wait here, holding no pooled connection, so a burst of them never
    /// starves the one holding the lock of the connection it needs.
    accounts: std::sync::Arc<
        std::sync::Mutex<std::collections::HashMap<String, std::sync::Arc<tokio::sync::Mutex<()>>>>,
    >,
}

/// Past this many tracked accounts, unused locks are dropped.
const TRACKED_ACCOUNT_LOCKS: usize = 1024;

/// How long one request waits for another process's hold on an account.
const ACCOUNT_LOCK_TIMEOUT: &str = "SET LOCAL lock_timeout = '15s'";

impl PgPayPalStore {
    /// The store over `pool`.
    pub fn new(pool: PgPool) -> Self {
        Self {
            pool,
            accounts: Default::default(),
        }
    }

    fn account_lock(&self, user_id: &str) -> std::sync::Arc<tokio::sync::Mutex<()>> {
        let mut accounts = self.accounts.lock().unwrap_or_else(|e| e.into_inner());
        if accounts.len() > TRACKED_ACCOUNT_LOCKS {
            accounts.retain(|_, lock| std::sync::Arc::strong_count(lock) > 1);
        }
        accounts.entry(user_id.to_owned()).or_default().clone()
    }
}

struct Row {
    id: String,
    user_id: String,
    plan_id: String,
    status: String,
    next_billing_time: Option<DateTime<Utc>>,
    access_until: Option<DateTime<Utc>>,
    payer: uuid::Uuid,
    for_team: bool,
    team_id: Option<uuid::Uuid>,
    quantity: i32,
    duplicate: bool,
}

impl TryFrom<Row> for StoredSubscription {
    type Error = PayPalStoreError;

    fn try_from(row: Row) -> Result<Self, Self::Error> {
        Ok(StoredSubscription {
            status: PayPalStatus::parse(&row.status).ok_or(PayPalStoreError::UnknownStatus)?,
            id: row.id,
            user_id: row.user_id,
            plan_id: row.plan_id,
            next_billing_time: row.next_billing_time,
            access_until: row.access_until,
            payer: row.payer,
            for_team: row.for_team,
            team_id: row.team_id,
            quantity: u32::try_from(row.quantity).map_err(|_| PayPalStoreError::BadQuantity)?,
            duplicate: row.duplicate,
        })
    }
}

impl PayPalStore for PgPayPalStore {
    type Error = PayPalStoreError;

    async fn insert(&self, row: &StoredSubscription) -> Result<(), PayPalStoreError> {
        sqlx::query!(
            r#"
            INSERT INTO paypal_subscription (id, user_id, plan_id, status, next_billing_time, access_until, payer, for_team, team_id, quantity, duplicate)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            ON CONFLICT (id) DO NOTHING
            "#,
            row.id,
            row.user_id,
            row.plan_id,
            row.status.as_str(),
            row.next_billing_time,
            row.access_until,
            row.payer,
            row.for_team,
            row.team_id,
            i32::try_from(row.quantity).map_err(|_| PayPalStoreError::BadQuantity)?,
            row.duplicate,
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn get(&self, id: &str) -> Result<Option<StoredSubscription>, PayPalStoreError> {
        sqlx::query_as!(
            Row,
            r#"
            SELECT id, user_id, plan_id, status, next_billing_time, access_until, payer, for_team, team_id, quantity, duplicate
            FROM paypal_subscription
            WHERE id = $1
            "#,
            id,
        )
        .fetch_optional(&self.pool)
        .await?
        .map(StoredSubscription::try_from)
        .transpose()
    }

    async fn for_user(&self, user_id: &str) -> Result<Vec<StoredSubscription>, PayPalStoreError> {
        sqlx::query_as!(
            Row,
            r#"
            SELECT id, user_id, plan_id, status, next_billing_time, access_until, payer, for_team, team_id, quantity, duplicate
            FROM paypal_subscription
            WHERE user_id = $1
            ORDER BY created_at DESC
            "#,
            user_id,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(StoredSubscription::try_from)
        .collect()
    }

    async fn for_team(
        &self,
        team_id: &uuid::Uuid,
    ) -> Result<Vec<StoredSubscription>, PayPalStoreError> {
        sqlx::query_as!(
            Row,
            r#"
            SELECT id, user_id, plan_id, status, next_billing_time, access_until, payer, for_team, team_id, quantity, duplicate
            FROM paypal_subscription
            WHERE team_id = $1
            ORDER BY created_at DESC
            "#,
            team_id,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(StoredSubscription::try_from)
        .collect()
    }

    async fn unsettled_duplicates(&self) -> Result<Vec<StoredSubscription>, PayPalStoreError> {
        sqlx::query_as!(
            Row,
            r#"
            SELECT id, user_id, plan_id, status, next_billing_time, access_until, payer, for_team, team_id, quantity, duplicate
            FROM paypal_subscription
            WHERE duplicate AND status NOT IN ('CANCELLED', 'EXPIRED')
            ORDER BY updated_at
            LIMIT 500
            "#,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(StoredSubscription::try_from)
        .collect()
    }

    async fn orphaned(&self) -> Result<Vec<StoredSubscription>, PayPalStoreError> {
        sqlx::query_as!(
            Row,
            r#"
            SELECT id, user_id, plan_id, status, next_billing_time, access_until, payer, for_team, team_id, quantity, duplicate
            FROM paypal_subscription
            WHERE for_team AND team_id IS NULL AND status IN ('ACTIVE', 'SUSPENDED')
            ORDER BY updated_at
            LIMIT 500
            "#,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(StoredSubscription::try_from)
        .collect()
    }

    type Guard = AccountLock;

    async fn lock(&self, user_id: &str) -> Result<Self::Guard, PayPalStoreError> {
        // A transaction-scoped advisory lock: it is released when the guard
        // commits or is dropped (rolled back), and never outlives it.
        // This process's waiters queue without a connection; only the holder
        // takes one.
        let local = self.account_lock(user_id).lock_owned().await;
        let mut tx = self.pool.begin().await?;
        sqlx::query(ACCOUNT_LOCK_TIMEOUT).execute(&mut *tx).await?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
            .bind(format!("paypal:user:{user_id}"))
            .execute(&mut *tx)
            .await?;
        Ok(AccountLock(Some(tx), local))
    }

    async fn save(&self, row: &StoredSubscription) -> Result<(), PayPalStoreError> {
        // The owner and id are fixed at creation; only PayPal's state moves.
        sqlx::query!(
            r#"
            UPDATE paypal_subscription
            SET plan_id = $2, status = $3, next_billing_time = $4, access_until = $5, quantity = $6, duplicate = $7, updated_at = now()
            WHERE id = $1
            "#,
            row.id,
            row.plan_id,
            row.status.as_str(),
            row.next_billing_time,
            row.access_until,
            i32::try_from(row.quantity).map_err(|_| PayPalStoreError::BadQuantity)?,
            row.duplicate,
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn ended(&self, now: DateTime<Utc>) -> Result<Vec<StoredSubscription>, PayPalStoreError> {
        sqlx::query_as!(
            Row,
            r#"
            SELECT id, user_id, plan_id, status, next_billing_time, access_until, payer, for_team, team_id, quantity, duplicate
            FROM paypal_subscription
            WHERE status = 'CANCELLED' AND access_until IS NOT NULL AND access_until <= $1
            ORDER BY access_until
            LIMIT 500
            "#,
            now,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(StoredSubscription::try_from)
        .collect()
    }

    async fn stale_pending(
        &self,
        before: DateTime<Utc>,
    ) -> Result<Vec<StoredSubscription>, PayPalStoreError> {
        sqlx::query_as!(
            Row,
            r#"
            SELECT id, user_id, plan_id, status, next_billing_time, access_until, payer, for_team, team_id, quantity, duplicate
            FROM paypal_subscription
            WHERE status = 'APPROVAL_PENDING' AND created_at < $1
            ORDER BY created_at
            LIMIT 500
            "#,
            before,
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(StoredSubscription::try_from)
        .collect()
    }
}

/// A roles or identity failure.
#[derive(Debug, thiserror::Error)]
#[error("subscriber access update failed")]
pub struct AccessError(#[source] anyhow::Error);

/// Roles, the used-trial flag, and team seat roles, through their owners.
pub struct PgSubscriberAccess<Roles, Teams> {
    /// The roles domain.
    pub roles: Arc<Roles>,
    /// The teams domain, to restore a member's seat roles after a revoke.
    pub teams: Arc<Teams>,
    /// The used-trial flag.
    pub identity: PgStripeIdentity,
    /// MacroDB, to read the used-trial flag.
    pub pool: PgPool,
    /// Stripe, for the account's Stripe subscription history.
    pub stripe: Arc<stripe::Client>,
}

impl<Roles, Teams> SubscriberAccess for PgSubscriberAccess<Roles, Teams>
where
    Roles: UserRolesAndPermissionsService,
    Teams: TeamService,
{
    type Error = AccessError;

    async fn grant(&self, user: &MacroUserIdStr<'_>, tier: ProductTier) -> Result<(), AccessError> {
        self.roles
            .update_user_roles_and_permissions_for_subscription(user, RoleStatus::Active, tier)
            .await
            .map_err(|error| AccessError(anyhow::Error::new(error)))
    }

    async fn revoke(
        &self,
        user: &MacroUserIdStr<'_>,
        status: RoleStatus,
        tier: ProductTier,
    ) -> Result<(), AccessError> {
        self.roles
            .update_user_roles_and_permissions_for_subscription(user, status, tier)
            .await
            .map_err(|error| AccessError(anyhow::Error::new(error)))?;
        // A paying team's seat may grant the same tier role: stamp it again,
        // as the Stripe personal-plan consumer does.
        self.teams
            .restore_member_seat_roles(user)
            .await
            .map_err(|error| AccessError(anyhow::Error::new(error)))
    }

    async fn grant_team(&self, team_id: &uuid::Uuid, plan: SeatPlan) -> Result<(), AccessError> {
        // Paying first: restoring stamps seats only on a paying team.
        self.teams
            .patch_team_payment_status(team_id, true)
            .await
            .map_err(|error| AccessError(anyhow::Error::new(error)))?;
        // The subscription bills every seat at the plan bought: record it so
        // the restore below stamps that tier, not the seats' old plan.
        self.teams
            .set_billable_seat_plans(team_id, plan)
            .await
            .map_err(|error| AccessError(anyhow::Error::new(error)))?;
        self.teams
            .restore_permissions_for_team_members(team_id, None)
            .await
            .map_err(|error| AccessError(anyhow::Error::new(error)))
    }

    async fn revoke_team(&self, team_id: &uuid::Uuid) -> Result<(), AccessError> {
        self.teams
            .revoke_permissions_for_team_members(team_id)
            .await
            .map_err(|error| AccessError(anyhow::Error::new(error)))?;
        self.teams
            .patch_team_payment_status(team_id, false)
            .await
            .map_err(|error| AccessError(anyhow::Error::new(error)))
    }

    async fn has_live_store_plan(
        &self,
        user: &MacroUserIdStr<'_>,
        now: chrono::DateTime<chrono::Utc>,
    ) -> Result<bool, AccessError> {
        sqlx::query_scalar!(
            r#"SELECT EXISTS (
                 SELECT 1 FROM store_transaction
                 WHERE user_id = $1 AND kind = 'plan' AND status IN ('active', 'grace')
                   AND expires_at > $2
               ) AS "live!""#,
            user.as_ref(),
            now,
        )
        .fetch_one(&self.pool)
        .await
        .map_err(|error| AccessError(anyhow::Error::new(error)))
    }

    async fn mark_trialed(&self, user: &MacroUserIdStr<'_>) -> Result<(), AccessError> {
        self.identity
            .mark_has_trialed(user)
            .await
            .map_err(AccessError)
    }

    async fn has_trialed(&self, user: &MacroUserIdStr<'_>) -> Result<bool, AccessError> {
        let row = sqlx::query!(
            r#"
            SELECT m.has_trialed
            FROM "User" u JOIN macro_user m ON m.id = u.macro_user_id
            WHERE u.id = $1
            "#,
            user.as_ref(),
        )
        .fetch_optional(&self.pool)
        .await
        .map_err(|error| AccessError(anyhow::Error::new(error)))?;
        Ok(row.is_some_and(|row| row.has_trialed))
    }

    async fn payer_id(&self, user: &MacroUserIdStr<'_>) -> Result<Option<uuid::Uuid>, AccessError> {
        let row = sqlx::query!(
            r#"SELECT macro_user_id FROM "User" WHERE id = $1"#,
            user.as_ref(),
        )
        .fetch_optional(&self.pool)
        .await
        .map_err(|error| AccessError(anyhow::Error::new(error)))?;
        Ok(row.map(|row| row.macro_user_id))
    }

    async fn stripe_history(
        &self,
        user: &MacroUserIdStr<'_>,
    ) -> Result<SubscriptionHistory, AccessError> {
        let Some(customer) =
            quewd_db_client::user::get::get_stripe_customer_id_by_user_id(&self.pool, user)
                .await
                .map_err(|error| AccessError(anyhow::anyhow!(error)))?
        else {
            return Ok(SubscriptionHistory::default());
        };
        let customer = customer
            .parse()
            .map_err(|error| AccessError(anyhow::Error::new(error)))?;
        crate::outbound::subscription_checkout::subscription_history(&self.stripe, &customer)
            .await
            .map_err(|error| AccessError(anyhow::Error::new(error)))
    }

    async fn seat_count(&self, team_id: &uuid::Uuid) -> Result<u64, AccessError> {
        self.teams
            .billable_seat_count(team_id)
            .await
            .map_err(|error| AccessError(anyhow::Error::new(error)))
    }
}
