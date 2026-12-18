//! `store_transaction` and `store_notification` in MacroDB, and the
//! entitlement effects of a store purchase: roles, the used-trial flag and
//! wallet credits, through their owners.
//!
//! Queries are runtime-checked (`sqlx::query`) so the store tables need no
//! `.sqlx` cache entry; the tests run them against the real migration.

use std::sync::Arc;

use ai_billing::domain::{CreditGrant, CreditGrantRepo, CreditGrantService, EntitlementSource};
use chrono::{DateTime, Utc};
use quewd_user_id::user_id::MacroUserIdStr;
use roles_and_permissions::domain::model::{ProductTier, SubscriptionStatus as RoleStatus};
use roles_and_permissions::domain::port::UserRolesAndPermissionsService;
use sqlx::{PgPool, Row};
use teams::domain::team_repo::TeamService;
use uuid::Uuid;

use crate::domain::store_purchases::{Platform, ProductKind, StoreState, StoredPurchase};
use crate::outbound::stripe_identity::PgStripeIdentity;
use crate::service::store_billing::{
    NewPurchase, PortError, PurchaseUpdate, StoreEntitlements, StorePurchases,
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

const COLUMNS: &str = "t.id, t.platform, t.store_ref, t.user_id, m.id AS payer, t.product_id, \
    t.status, t.expires_at, t.last_event_at, t.credits_granted_at, t.credits_reversed_at, t.trial";

fn bad(what: &'static str) -> PortError {
    PortError::new(anyhow::anyhow!("stored store purchase has a bad {what}"))
}

fn row_to_purchase(row: &sqlx::postgres::PgRow) -> Result<StoredPurchase, PortError> {
    let platform: String = row.try_get("platform").map_err(PortError::new)?;
    let state: String = row.try_get("status").map_err(PortError::new)?;
    let granted: Option<DateTime<Utc>> = row.try_get("credits_granted_at").map_err(PortError::new)?;
    let reversed: Option<DateTime<Utc>> =
        row.try_get("credits_reversed_at").map_err(PortError::new)?;
    Ok(StoredPurchase {
        id: row.try_get("id").map_err(PortError::new)?,
        platform: Platform::parse(&platform).ok_or_else(|| bad("platform"))?,
        store_ref: row.try_get("store_ref").map_err(PortError::new)?,
        user_id: row.try_get("user_id").map_err(PortError::new)?,
        payer: row.try_get("payer").map_err(PortError::new)?,
        product_id: row.try_get("product_id").map_err(PortError::new)?,
        state: StoreState::parse(&state).ok_or_else(|| bad("status"))?,
        expires_at: row.try_get("expires_at").map_err(PortError::new)?,
        last_event_at: row.try_get("last_event_at").map_err(PortError::new)?,
        credits_granted: granted.is_some(),
        credits_reversed: reversed.is_some(),
        trial: row.try_get("trial").map_err(PortError::new)?,
    })
}

impl StorePurchases for PgStorePurchases {
    async fn get(
        &self,
        platform: Platform,
        store_ref: &str,
    ) -> Result<Option<StoredPurchase>, PortError> {
        let row = sqlx::query(&format!(
            r#"SELECT {COLUMNS} FROM store_transaction t
               JOIN "User" u ON u.id = t.user_id
               JOIN macro_user m ON m.id = u.macro_user_id
               WHERE t.platform = $1 AND t.store_ref = $2"#
        ))
        .bind(platform.as_str())
        .bind(store_ref)
        .fetch_optional(&self.pool)
        .await
        .map_err(PortError::new)?;
        row.as_ref().map(row_to_purchase).transpose()
    }

    async fn insert(&self, row: &NewPurchase) -> Result<bool, PortError> {
        let (kind, tier, cents) = match row.kind {
            ProductKind::Plan(tier) => ("plan", Some(tier_name(tier)), None),
            ProductKind::Credits(cents) => ("credits", None, Some(i64::from(cents))),
        };
        let result = sqlx::query(
            r#"INSERT INTO store_transaction
                (id, platform, store_ref, user_id, product_id, kind, tier, credits_cents,
                 status, environment, trial, expires_at, last_event_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
               ON CONFLICT (platform, store_ref) DO NOTHING"#,
        )
        .bind(row.id)
        .bind(row.platform.as_str())
        .bind(&row.store_ref)
        .bind(&row.user_id)
        .bind(&row.product_id)
        .bind(kind)
        .bind(tier)
        .bind(cents)
        .bind(row.state.as_str())
        .bind(row.environment.as_str())
        .bind(row.trial)
        .bind(row.expires_at)
        .bind(row.event_at)
        .execute(&self.pool)
        .await
        .map_err(PortError::new)?;
        Ok(result.rows_affected() == 1)
    }

    async fn update(&self, row: &PurchaseUpdate) -> Result<(), PortError> {
        // The newest event wins: an older one never overwrites a newer state.
        sqlx::query(
            r#"UPDATE store_transaction SET
                 product_id = $2, status = $3, expires_at = $4, last_event_at = $5, trial = $6,
                 credits_granted_at = CASE WHEN $7 THEN COALESCE(credits_granted_at, now()) ELSE credits_granted_at END,
                 credits_reversed_at = CASE WHEN $8 THEN COALESCE(credits_reversed_at, now()) ELSE credits_reversed_at END,
                 updated_at = now()
               WHERE id = $1 AND last_event_at <= $5"#,
        )
        .bind(row.id)
        .bind(&row.product_id)
        .bind(row.state.as_str())
        .bind(row.expires_at)
        .bind(row.event_at)
        .bind(row.trial)
        .bind(row.credits_granted)
        .bind(row.credits_reversed)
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
        let result = sqlx::query(
            "INSERT INTO store_notification (platform, notification_id) VALUES ($1, $2)
             ON CONFLICT DO NOTHING",
        )
        .bind(platform.as_str())
        .bind(notification_id)
        .execute(&self.pool)
        .await
        .map_err(PortError::new)?;
        Ok(result.rows_affected() == 1)
    }

    async fn lapsed(&self, now: DateTime<Utc>) -> Result<Vec<StoredPurchase>, PortError> {
        let rows = sqlx::query(&format!(
            r#"SELECT {COLUMNS} FROM store_transaction t
               JOIN "User" u ON u.id = t.user_id
               JOIN macro_user m ON m.id = u.macro_user_id
               WHERE t.kind = 'plan' AND t.status IN ('active', 'grace') AND t.expires_at <= $1
               ORDER BY t.expires_at LIMIT 500"#
        ))
        .bind(now)
        .fetch_all(&self.pool)
        .await
        .map_err(PortError::new)?;
        rows.iter().map(row_to_purchase).collect()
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

impl<Roles, Teams, Entitlements> StoreEntitlements for PgStoreEntitlements<Roles, Teams, Entitlements>
where
    Roles: UserRolesAndPermissionsService,
    Teams: TeamService,
    Entitlements: EntitlementSource,
{
    async fn payer_id(&self, user: &MacroUserIdStr<'_>) -> Result<Option<Uuid>, PortError> {
        sqlx::query_scalar(r#"SELECT macro_user_id FROM "User" WHERE id = $1"#)
            .bind(user.as_ref())
            .fetch_optional(&self.pool)
            .await
            .map_err(PortError::new)
    }

    async fn user_for_payer(&self, payer: Uuid) -> Result<Option<String>, PortError> {
        sqlx::query_scalar(r#"SELECT id FROM "User" WHERE macro_user_id = $1 LIMIT 1"#)
            .bind(payer)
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
        let flag: Option<bool> = sqlx::query_scalar(
            r#"SELECT m.has_trialed FROM "User" u JOIN macro_user m ON m.id = u.macro_user_id
               WHERE u.id = $1"#,
        )
        .bind(user.as_ref())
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

    async fn has_other_live_plan(
        &self,
        user: &MacroUserIdStr<'_>,
        platform: Platform,
        store_ref: &str,
        now: DateTime<Utc>,
    ) -> Result<bool, PortError> {
        sqlx::query_scalar(
            r#"SELECT EXISTS (
                 SELECT 1 FROM paypal_subscription
                 WHERE user_id = $1 AND NOT for_team
                   AND (status IN ('ACTIVE', 'SUSPENDED')
                        OR (status = 'CANCELLED' AND access_until > $2))
               ) OR EXISTS (
                 SELECT 1 FROM store_transaction
                 WHERE user_id = $1 AND kind = 'plan' AND status IN ('active', 'grace')
                   AND expires_at > $2 AND NOT (platform = $3 AND store_ref = $4)
               )"#,
        )
        .bind(user.as_ref())
        .bind(now)
        .bind(platform.as_str())
        .bind(store_ref)
        .fetch_one(&self.pool)
        .await
        .map_err(PortError::new)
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
        let payer: Option<String> =
            sqlx::query_scalar("SELECT user_id FROM ai_credit_ledger WHERE id = $1")
                .bind(granted_id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(PortError::new)?;
        let Some(payer) = payer else {
            return Ok(false);
        };
        // The same row lock purchases and settlement take on the payer.
        sqlx::query("INSERT INTO ai_billing_account (user_id) VALUES ($1) ON CONFLICT DO NOTHING")
            .bind(&payer)
            .execute(&mut *tx)
            .await
            .map_err(PortError::new)?;
        sqlx::query("SELECT user_id FROM ai_billing_account WHERE user_id = $1 FOR UPDATE")
            .bind(&payer)
            .fetch_one(&mut *tx)
            .await
            .map_err(PortError::new)?;
        let result = sqlx::query(
            "INSERT INTO ai_credit_ledger (id, user_id, kind, delta_cents, note)
             VALUES ($1, $2, 'adjustment', $3, $4) ON CONFLICT (id) DO NOTHING",
        )
        .bind(ledger_id)
        .bind(&payer)
        .bind(-i64::from(cents))
        .bind(note)
        .execute(&mut *tx)
        .await
        .map_err(PortError::new)?;
        tx.commit().await.map_err(PortError::new)?;
        Ok(result.rows_affected() == 1)
}

/// Keeps the unused-import lint quiet for the repo trait used by the credit
/// service's bound.
const _: fn() = || {
    fn needs<T: CreditGrantRepo>() {}
    needs::<ai_billing::outbound::PgCreditGrantRepo>();
};
