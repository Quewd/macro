//! `store_transaction` and `store_notification` in MacroDB, and the
//! entitlement effects of a store purchase: roles, the used-trial flag and
//! wallet credits, through their owners.

use std::sync::Arc;

use ai_billing::domain::{CreditGrant, CreditGrantService, EntitlementSource};
use chrono::{DateTime, Utc};
use quewd_user_id::user_id::MacroUserIdStr;
use roles_and_permissions::domain::model::{ProductTier, SubscriptionStatus as RoleStatus};
use roles_and_permissions::domain::port::UserRolesAndPermissionsService;
use sqlx::PgPool;
use teams::domain::team_repo::TeamService;
use uuid::Uuid;

use crate::domain::store_purchases::{Platform, ProductKind, StoreState, StoredPurchase};
use crate::outbound::stripe_identity::PgStripeIdentity;
use crate::service::store_billing::{
    NewPurchase, OtherPlans, PortError, PurchaseUpdate, StoreEntitlements, StorePurchases,
};

#[cfg(test)]
mod test;

/// MacroDB's store purchase tables.
#[derive(Clone)]
pub struct PgStorePurchases {
    pool: PgPool,
}

impl PgStorePurchases {
    /// The store over `pool`.
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn bad(what: &'static str) -> PortError {
    PortError::new(anyhow::anyhow!("stored store purchase has a bad {what}"))
}

/// One `store_transaction` row with its account's payer id.
struct Row {
    id: Uuid,
    platform: String,
    store_ref: String,
    user_id: String,
    payer: Uuid,
    product_id: String,
    status: String,
    expires_at: Option<DateTime<Utc>>,
    last_event_at: DateTime<Utc>,
    credits_granted_at: Option<DateTime<Utc>>,
    credits_reversed_at: Option<DateTime<Utc>>,
    trial: bool,
}

fn purchase(row: Row) -> Result<StoredPurchase, PortError> {
    Ok(StoredPurchase {
        id: row.id,
        platform: Platform::parse(&row.platform).ok_or_else(|| bad("platform"))?,
        store_ref: row.store_ref,
        user_id: row.user_id,
        payer: row.payer,
        product_id: row.product_id,
        state: StoreState::parse(&row.status).ok_or_else(|| bad("status"))?,
        expires_at: row.expires_at,
        last_event_at: row.last_event_at,
        credits_granted: row.credits_granted_at.is_some(),
        credits_reversed: row.credits_reversed_at.is_some(),
        trial: row.trial,
    })
}

impl StorePurchases for PgStorePurchases {
    type Lock = sqlx::Transaction<'static, sqlx::Postgres>;

    async fn get(
        &self,
        platform: Platform,
        store_ref: &str,
    ) -> Result<Option<StoredPurchase>, PortError> {
        let row = sqlx::query_as!(
            Row,
            r#"SELECT t.id AS "id!", t.platform AS "platform!", t.store_ref AS "store_ref!",
                      t.user_id AS "user_id!", m.id AS "payer!", t.product_id AS "product_id!",
                      t.status AS "status!", t.expires_at, t.last_event_at AS "last_event_at!",
                      t.credits_granted_at, t.credits_reversed_at, t.trial AS "trial!"
               FROM store_transaction t
               JOIN "User" u ON u.id = t.user_id
               JOIN macro_user m ON m.id = u.macro_user_id
               WHERE t.platform = $1 AND t.store_ref = $2"#,
            platform.as_str(),
            store_ref,
        )
        .fetch_optional(&self.pool)
        .await
        .map_err(PortError::new)?;
        row.map(purchase).transpose()
    }

    async fn insert(&self, row: &NewPurchase) -> Result<bool, PortError> {
        let (kind, tier, cents) = match row.kind {
            ProductKind::Plan(tier) => ("plan", Some(tier_name(tier)), None),
            ProductKind::Credits(cents) => ("credits", None, Some(i64::from(cents))),
        };
        let result = sqlx::query!(
            r#"INSERT INTO store_transaction
                (id, platform, store_ref, user_id, product_id, kind, tier, credits_cents,
                 status, environment, trial, expires_at, last_event_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
               ON CONFLICT (platform, store_ref) DO NOTHING"#,
            row.id,
            row.platform.as_str(),
            row.store_ref,
            row.user_id,
            row.product_id,
            kind,
            tier,
            cents,
            row.state.as_str(),
            row.environment.as_str(),
            row.trial,
            row.expires_at,
            row.event_at,
        )
        .execute(&self.pool)
        .await
        .map_err(PortError::new)?;
        Ok(result.rows_affected() == 1)
    }

    async fn update(&self, row: &PurchaseUpdate) -> Result<(), PortError> {
        // The newest event wins: an older one never overwrites a newer state.
        sqlx::query!(
            r#"UPDATE store_transaction SET
                 product_id = $2, status = $3, expires_at = $4, last_event_at = $5, trial = $6,
                 credits_granted_at = CASE WHEN $7::bool THEN COALESCE(credits_granted_at, now()) ELSE credits_granted_at END,
                 credits_reversed_at = CASE WHEN $8::bool THEN COALESCE(credits_reversed_at, now()) ELSE credits_reversed_at END,
                 updated_at = now()
               WHERE id = $1 AND last_event_at <= $5"#,
            row.id,
            row.product_id,
            row.state.as_str(),
            row.expires_at,
            row.event_at,
            row.trial,
            row.credits_granted,
            row.credits_reversed,
        )
        .execute(&self.pool)
        .await
        .map_err(PortError::new)?;
        Ok(())
    }

    async fn begin_notification(
        &self,
        platform: Platform,
        notification_id: &str,
    ) -> Result<bool, PortError> {
        let result = sqlx::query!(
            "INSERT INTO store_notification (platform, notification_id) VALUES ($1, $2)
             ON CONFLICT (platform, notification_id) DO UPDATE SET received_at = now()
             WHERE store_notification.outcome IS NULL
               AND store_notification.received_at < now() - interval '60 seconds'",
            platform.as_str(),
            notification_id,
        )
        .execute(&self.pool)
        .await
        .map_err(PortError::new)?;
        Ok(result.rows_affected() == 1)
    }

    async fn finish_notification(
        &self,
        platform: Platform,
        notification_id: &str,
    ) -> Result<(), PortError> {
        sqlx::query!(
            "UPDATE store_notification SET outcome = 'applied'
             WHERE platform = $1 AND notification_id = $2",
            platform.as_str(),
            notification_id,
        )
        .execute(&self.pool)
        .await
        .map_err(PortError::new)?;
        Ok(())
    }

    async fn lock_lineage(
        &self,
        platform: Platform,
        store_ref: &str,
    ) -> Result<Self::Lock, PortError> {
        let mut tx = self.pool.begin().await.map_err(PortError::new)?;
        // Held by this open transaction; it ends when the guard drops.
        sqlx::query!(
            "SELECT pg_advisory_xact_lock(hashtextextended($1, 0)) AS \"locked\"",
            format!("store_transaction:{}:{store_ref}", platform.as_str()),
        )
        .fetch_one(&mut *tx)
        .await
        .map_err(PortError::new)?;
        Ok(tx)
    }

    async fn forget_notification(
        &self,
        platform: Platform,
        notification_id: &str,
    ) -> Result<(), PortError> {
        sqlx::query!(
            "DELETE FROM store_notification WHERE platform = $1 AND notification_id = $2",
            platform.as_str(),
            notification_id,
        )
        .execute(&self.pool)
        .await
        .map_err(PortError::new)?;
        Ok(())
    }

    async fn live_plan(
        &self,
        user_id: &str,
        now: DateTime<Utc>,
    ) -> Result<Option<StoredPurchase>, PortError> {
        let row = sqlx::query_as!(
            Row,
            r#"SELECT t.id AS "id!", t.platform AS "platform!", t.store_ref AS "store_ref!",
                      t.user_id AS "user_id!", m.id AS "payer!", t.product_id AS "product_id!",
                      t.status AS "status!", t.expires_at, t.last_event_at AS "last_event_at!",
                      t.credits_granted_at, t.credits_reversed_at, t.trial AS "trial!"
               FROM store_transaction t
               JOIN "User" u ON u.id = t.user_id
               JOIN macro_user m ON m.id = u.macro_user_id
               WHERE t.user_id = $1 AND t.kind = 'plan' AND t.status IN ('active', 'grace')
                 AND (t.expires_at IS NULL OR t.expires_at > $2)
               ORDER BY t.expires_at DESC NULLS FIRST LIMIT 1"#,
            user_id,
            now,
        )
        .fetch_optional(&self.pool)
        .await
        .map_err(PortError::new)?;
        row.map(purchase).transpose()
    }

    async fn lapsed(&self, now: DateTime<Utc>) -> Result<Vec<StoredPurchase>, PortError> {
        let rows = sqlx::query_as!(
            Row,
            r#"SELECT t.id AS "id!", t.platform AS "platform!", t.store_ref AS "store_ref!",
                      t.user_id AS "user_id!", m.id AS "payer!", t.product_id AS "product_id!",
                      t.status AS "status!", t.expires_at, t.last_event_at AS "last_event_at!",
                      t.credits_granted_at, t.credits_reversed_at, t.trial AS "trial!"
               FROM store_transaction t
               JOIN "User" u ON u.id = t.user_id
               JOIN macro_user m ON m.id = u.macro_user_id
               WHERE t.kind = 'plan' AND t.status IN ('active', 'grace') AND t.expires_at <= $1
               ORDER BY t.expires_at LIMIT 500"#,
            now,
        )
        .fetch_all(&self.pool)
        .await
        .map_err(PortError::new)?;
        rows.into_iter().map(purchase).collect()
    }
}

fn tier_name(tier: ProductTier) -> &'static str {
    match tier {
        ProductTier::Business => "business",
        ProductTier::Max => "max",
        _ => "premium",
    }
}

/// Roles, trial flag, plan overlap and wallet credits for store purchases.
pub struct PgStoreEntitlements<Roles, Teams, Entitlements> {
    /// The roles domain.
    pub roles: Arc<Roles>,
    /// The teams domain, to restore a member's seat roles after a revoke.
    pub teams: Arc<Teams>,
    /// The used-trial flag.
    pub identity: PgStripeIdentity,
    /// MacroDB.
    pub pool: PgPool,
    /// Wallet credit grants, which pay out only on a paid plan.
    pub credits: CreditGrantService<Entitlements, ai_billing::outbound::PgCreditGrantRepo>,
}

impl<Roles, Teams, Entitlements> StoreEntitlements
    for PgStoreEntitlements<Roles, Teams, Entitlements>
where
    Roles: UserRolesAndPermissionsService,
    Teams: TeamService,
    Entitlements: EntitlementSource,
{
    async fn payer_id(&self, user: &MacroUserIdStr<'_>) -> Result<Option<Uuid>, PortError> {
        sqlx::query_scalar!(
            r#"SELECT macro_user_id FROM "User" WHERE id = $1"#,
            user.as_ref(),
        )
        .fetch_optional(&self.pool)
        .await
        .map_err(PortError::new)
    }

    async fn user_for_payer(&self, payer: Uuid) -> Result<Option<String>, PortError> {
        sqlx::query_scalar!(
            r#"SELECT id FROM "User" WHERE macro_user_id = $1 LIMIT 1"#,
            payer,
        )
        .fetch_optional(&self.pool)
        .await
        .map_err(PortError::new)
    }

    async fn grant(&self, user: &MacroUserIdStr<'_>, tier: ProductTier) -> Result<(), PortError> {
        self.roles
            .update_user_roles_and_permissions_for_subscription(user, RoleStatus::Active, tier)
            .await
            .map_err(PortError::new)
    }

    async fn revoke(
        &self,
        user: &MacroUserIdStr<'_>,
        status: RoleStatus,
        tier: ProductTier,
    ) -> Result<(), PortError> {
        self.roles
            .update_user_roles_and_permissions_for_subscription(user, status, tier)
            .await
            .map_err(PortError::new)?;
        // A paying team's seat may grant the same tier role: stamp it again.
        self.teams
            .restore_member_seat_roles(user)
            .await
            .map_err(PortError::new)
    }

    async fn has_trialed(&self, user: &MacroUserIdStr<'_>) -> Result<bool, PortError> {
        let flag = sqlx::query_scalar!(
            r#"SELECT m.has_trialed FROM "User" u JOIN macro_user m ON m.id = u.macro_user_id
               WHERE u.id = $1"#,
            user.as_ref(),
        )
        .fetch_optional(&self.pool)
        .await
        .map_err(PortError::new)?;
        Ok(flag.unwrap_or(false))
    }

    async fn mark_trialed(&self, user: &MacroUserIdStr<'_>) -> Result<(), PortError> {
        self.identity
            .mark_has_trialed(user)
            .await
            .map_err(PortError::new)
    }

    async fn other_live_plans(
        &self,
        user: &MacroUserIdStr<'_>,
        platform: Platform,
        store_ref: &str,
        now: DateTime<Utc>,
    ) -> Result<OtherPlans, PortError> {
        other_live_plans(&self.pool, user.as_ref(), platform, store_ref, now).await
    }

    async fn can_hold_credits(&self, user: &MacroUserIdStr<'_>) -> Result<bool, PortError> {
        match self.credits.target(user).await {
            Ok(_) => Ok(true),
            Err(ai_billing::domain::BillingError::FreePlan) => Ok(false),
            Err(error) => Err(PortError::new(error)),
        }
    }

    async fn grant_credits(
        &self,
        user: &MacroUserIdStr<'_>,
        ledger_id: Uuid,
        cents: u32,
        note: &str,
    ) -> Result<bool, PortError> {
        let amount = std::num::NonZeroU32::new(cents)
            .ok_or_else(|| PortError::new(anyhow::anyhow!("a credit pack has no cents")))?;
        let grant = CreditGrant {
            id: ledger_id,
            amount_cents: amount,
            note: note.to_owned(),
        };
        let (_, booked) = self
            .credits
            .grant(user, &grant)
            .await
            .map_err(PortError::new)?;
        Ok(booked)
    }

    async fn reverse_credits(
        &self,
        granted_id: Uuid,
        ledger_id: Uuid,
        cents: u32,
        note: &str,
    ) -> Result<bool, PortError> {
        reverse_ledger(&self.pool, granted_id, ledger_id, cents, note).await
    }
}

/// Whether `user` holds another live plan: a PayPal subscription, or the
/// products of the store plans other than the lineage `platform`/`store_ref`.
pub(crate) async fn other_live_plans(
    pool: &PgPool,
    user: &str,
    platform: Platform,
    store_ref: &str,
    now: DateTime<Utc>,
) -> Result<OtherPlans, PortError> {
    let paypal = sqlx::query_scalar!(
        r#"SELECT EXISTS (
             SELECT 1 FROM paypal_subscription
             WHERE user_id = $1 AND NOT for_team
               AND (status IN ('ACTIVE', 'SUSPENDED')
                    OR (status = 'CANCELLED' AND access_until > $2))
           ) AS "paypal!""#,
        user,
        now,
    )
    .fetch_one(pool)
    .await
    .map_err(PortError::new)?;
    let store_products = sqlx::query_scalar!(
        r#"SELECT product_id FROM store_transaction
           WHERE user_id = $1 AND kind = 'plan' AND status IN ('active', 'grace')
             AND expires_at > $2 AND NOT (platform = $3 AND store_ref = $4)"#,
        user,
        now,
        platform.as_str(),
        store_ref,
    )
    .fetch_all(pool)
    .await
    .map_err(PortError::new)?;
    Ok(OtherPlans {
        paypal,
        store_products,
    })
}

/// Books the negative ledger entry `ledger_id` against whoever the entry
/// `granted_id` paid; `false` when it exists already or the grant never did.
pub(crate) async fn reverse_ledger(
    pool: &PgPool,
    granted_id: Uuid,
    ledger_id: Uuid,
    cents: u32,
    note: &str,
) -> Result<bool, PortError> {
    let mut tx = pool.begin().await.map_err(PortError::new)?;
    let payer = sqlx::query_scalar!(
        "SELECT user_id FROM ai_credit_ledger WHERE id = $1",
        granted_id,
    )
    .fetch_optional(&mut *tx)
    .await
    .map_err(PortError::new)?;
    let Some(payer) = payer else {
        return Ok(false);
    };
    // The same row lock purchases and settlement take on the payer.
    sqlx::query!(
        "INSERT INTO ai_billing_account (user_id) VALUES ($1) ON CONFLICT DO NOTHING",
        payer,
    )
    .execute(&mut *tx)
    .await
    .map_err(PortError::new)?;
    sqlx::query_scalar!(
        "SELECT user_id FROM ai_billing_account WHERE user_id = $1 FOR UPDATE",
        payer,
    )
    .fetch_one(&mut *tx)
    .await
    .map_err(PortError::new)?;
    let result = sqlx::query!(
        "INSERT INTO ai_credit_ledger (id, user_id, kind, delta_cents, note)
         VALUES ($1, $2, 'adjustment', $3, $4) ON CONFLICT (id) DO NOTHING",
        ledger_id,
        payer,
        -i64::from(cents),
        note,
    )
    .execute(&mut *tx)
    .await
    .map_err(PortError::new)?;
    tx.commit().await.map_err(PortError::new)?;
    Ok(result.rows_affected() == 1)
}
