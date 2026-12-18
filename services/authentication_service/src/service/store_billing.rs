//! Applies purchases made inside the phone apps: verified store facts in,
//! entitlements out (roles, trial marker, wallet credits).
//!
//! The store's payload is verified before it gets here (Apple JWS chain, or
//! Google's own API); this service decides who it belongs to and what it
//! changes, once. Every effect is idempotent, so a replayed notification, a
//! second `verify` from the app or a crash between two steps never grants
//! twice.

use chrono::{DateTime, Utc};
use quewd_user_id::user_id::MacroUserIdStr;
use roles_and_permissions::domain::model::{ProductTier, SubscriptionStatus as RoleStatus};
use uuid::Uuid;

use crate::domain::store_purchases::{
    Decision, Environment, Platform, ProductKind, PurchaseFacts, Refusal, StoreProducts,
    StoreState, StoredPurchase, check_owner, decide, ledger_id,
};
use crate::service::subscription_status::billing::BillingInterval;
use crate::service::subscription_status::{BillingProvider, SubscriptionStatus};

#[cfg(test)]
mod test;

/// A storage or roles failure behind a port.
#[derive(Debug, thiserror::Error)]
#[error("store billing adapter failed")]
pub struct PortError(#[source] pub anyhow::Error);

impl PortError {
    /// Wraps any adapter error.
    pub fn new(error: impl Into<anyhow::Error>) -> Self {
        Self(error.into())
    }
}

/// A purchase row to store the first time a lineage is seen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewPurchase {
    /// Our id for the row.
    pub id: Uuid,
    /// The store.
    pub platform: Platform,
    /// Lineage key.
    pub store_ref: String,
    /// The account (`"User".id`).
    pub user_id: String,
    /// The product bought.
    pub product_id: String,
    /// What it gives.
    pub kind: ProductKind,
    /// Real or test money.
    pub environment: Environment,
    /// Starting state.
    pub state: StoreState,
    /// Starts with a trial.
    pub trial: bool,
    /// End of period.
    pub expires_at: Option<DateTime<Utc>>,
    /// Newest event applied.
    pub event_at: DateTime<Utc>,
}

/// What changed on an existing row.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PurchaseUpdate {
    /// The row.
    pub id: Uuid,
    /// The product now on the lineage (a plan can move up or down).
    pub product_id: String,
    /// New state.
    pub state: StoreState,
    /// New end of period.
    pub expires_at: Option<DateTime<Utc>>,
    /// Newest event applied.
    pub event_at: DateTime<Utc>,
    /// The lineage started with a trial.
    pub trial: bool,
    /// The pack's credits were booked.
    pub credits_granted: bool,
    /// The pack's credits were taken back.
    pub credits_reversed: bool,
}

/// `store_transaction` and `store_notification`.
pub trait StorePurchases: Send + Sync {
    /// Held while one lineage changes; releases on drop.
    type Lock: Send;
    /// The lineage's row.
    fn get(
        &self,
        platform: Platform,
        store_ref: &str,
    ) -> impl Future<Output = Result<Option<StoredPurchase>, PortError>> + Send;
    /// Stores a new lineage; `false` when another request stored it first.
    fn insert(&self, row: &NewPurchase) -> impl Future<Output = Result<bool, PortError>> + Send;
    /// Overwrites the lineage's state.
    fn update(&self, row: &PurchaseUpdate) -> impl Future<Output = Result<(), PortError>> + Send;
    /// Claims a webhook or Pub/Sub message; `false` when it was applied
    /// before or another request is applying it. A claim never finished is
    /// handed out again after a minute, so a dropped request is retried.
    fn begin_notification(
        &self,
        platform: Platform,
        notification_id: &str,
    ) -> impl Future<Output = Result<bool, PortError>> + Send;
    /// Marks a claimed notification applied.
    fn finish_notification(
        &self,
        platform: Platform,
        notification_id: &str,
    ) -> impl Future<Output = Result<(), PortError>> + Send;
    /// Forgets a notification whose application failed, so its redelivery
    /// is applied instead of dropped as a duplicate.
    fn forget_notification(
        &self,
        platform: Platform,
        notification_id: &str,
    ) -> impl Future<Output = Result<(), PortError>> + Send;
    /// The user's live plan lineage, the one renewing last.
    fn live_plan(
        &self,
        user_id: &str,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<Option<StoredPurchase>, PortError>> + Send;
    /// Holds every change to one lineage in turn until the guard drops, so an
    /// old event can never apply over a newer one half way.
    fn lock_lineage(
        &self,
        platform: Platform,
        store_ref: &str,
    ) -> impl Future<Output = Result<Self::Lock, PortError>> + Send;
    /// Lineages of a plan still holding access whose period ended by `now`.
    fn lapsed(
        &self,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<Vec<StoredPurchase>, PortError>> + Send;
}

/// Roles, the trial marker and wallet credits, through their owners.
pub trait StoreEntitlements: Send + Sync {
    /// The account's `macro_user.id`: the token the app passes to the store.
    fn payer_id(
        &self,
        user: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<Option<Uuid>, PortError>> + Send;
    /// The account (`"User".id`) a `macro_user.id` belongs to.
    fn user_for_payer(
        &self,
        payer: Uuid,
    ) -> impl Future<Output = Result<Option<String>, PortError>> + Send;
    /// Grant the subscriber role and `tier`.
    fn grant(
        &self,
        user: &MacroUserIdStr<'_>,
        tier: ProductTier,
    ) -> impl Future<Output = Result<(), PortError>> + Send;
    /// Remove the subscriber role and `tier`.
    fn revoke(
        &self,
        user: &MacroUserIdStr<'_>,
        status: RoleStatus,
        tier: ProductTier,
    ) -> impl Future<Output = Result<(), PortError>> + Send;
    /// Whether the account already used an introductory trial.
    fn has_trialed(
        &self,
        user: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<bool, PortError>> + Send;
    /// Record the used trial.
    fn mark_trialed(
        &self,
        user: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<(), PortError>> + Send;
    /// The account's other live plans (PayPal, other store lineages): what a
    /// revoke here must leave in place.
    fn other_live_plans(
        &self,
        user: &MacroUserIdStr<'_>,
        platform: Platform,
        store_ref: &str,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<OtherPlans, PortError>> + Send;
    /// Whether the account can hold wallet credits (it is on a paid plan).
    fn can_hold_credits(
        &self,
        user: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<bool, PortError>> + Send;
    /// Book credits on the payer's ledger under `ledger_id`; `false` when
    /// that entry exists. An account with no paid plan books nothing and
    /// fails, which the caller retries.
    fn grant_credits(
        &self,
        user: &MacroUserIdStr<'_>,
        ledger_id: Uuid,
        cents: u32,
        note: &str,
    ) -> impl Future<Output = Result<bool, PortError>> + Send;
    /// Take credits back from whoever the original entry `granted_id` paid.
    fn reverse_credits(
        &self,
        granted_id: Uuid,
        ledger_id: Uuid,
        cents: u32,
        note: &str,
    ) -> impl Future<Output = Result<bool, PortError>> + Send;
}

/// Reads a purchase's current state straight from its store, so a plan is
/// never ended on a missed notice alone.
pub trait StoreReader: Send + Sync {
    /// The lineage's current facts; `None` when this store cannot be read
    /// (the grace period then stands in for the check).
    fn current(
        &self,
        stored: &StoredPurchase,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<Option<PurchaseFacts>, PortError>> + Send;
}

/// No store can be read back.
#[derive(Debug, Clone, Copy, Default)]
pub struct NoReader;

impl StoreReader for NoReader {
    async fn current(
        &self,
        _: &StoredPurchase,
        _: DateTime<Utc>,
    ) -> Result<Option<PurchaseFacts>, PortError> {
        Ok(None)
    }
}

/// What else pays for the account besides the lineage being changed.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct OtherPlans {
    /// A live PayPal subscription of the account's own.
    pub paypal: bool,
    /// Products of its other live store plans.
    pub store_products: Vec<String>,
}

/// Plans ranked by what they include.
fn tier_rank(tier: ProductTier) -> u8 {
    match tier {
        ProductTier::Haiku => 0,
        ProductTier::Sonnet => 1,
        ProductTier::Opus => 2,
        ProductTier::Business => 3,
        ProductTier::Max => 4,
    }
}

/// Why a purchase was not applied.
#[derive(Debug, thiserror::Error)]
pub enum StoreBillingError {
    /// Nothing granted: wrong account, unknown product, sandbox not accepted.
    #[error(transparent)]
    Refused(#[from] Refusal),
    /// The caller has no payer id.
    #[error("account has no payer id")]
    NoAccount,
    /// A port failed; safe to retry.
    #[error(transparent)]
    Port(#[from] PortError),
}

/// How long past its period a plan waits for a late renewal notice before
/// the sweep ends it.
const SWEEP_GRACE: chrono::Duration = chrono::Duration::days(2);

/// What an applied event did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    /// Applied.
    Applied(Decision),
    /// A webhook seen before.
    Duplicate,
    /// A notification for a purchase of no account we know.
    Unmatched,
}

/// Applies store purchases.
pub struct StoreBilling<Store, Access, Reader = NoReader> {
    store: Store,
    access: Access,
    reader: Reader,
    products: StoreProducts,
    allow_sandbox: bool,
    sandbox_accounts: Vec<String>,
}

fn parse_user(user_id: &str) -> Result<MacroUserIdStr<'_>, PortError> {
    MacroUserIdStr::parse_from_str(user_id)
        .map_err(|_| PortError::new(anyhow::anyhow!("stored user id is malformed")))
}

impl<Store: StorePurchases, Access: StoreEntitlements> StoreBilling<Store, Access, NoReader> {
    /// The service over its ports.
    ///
    /// Sandbox and test purchases grant nothing unless `allow_sandbox` is on
    /// and the account is in `sandbox_accounts` (`*` admits everyone).
    pub fn new(
        store: Store,
        access: Access,
        products: StoreProducts,
        allow_sandbox: bool,
        sandbox_accounts: Vec<String>,
    ) -> Self {
        Self {
            store,
            access,
            reader: NoReader,
            products,
            allow_sandbox,
            sandbox_accounts,
        }
    }

    /// Reads purchases back from their stores before ending a plan.
    pub fn with_reader<R: StoreReader>(self, reader: R) -> StoreBilling<Store, Access, R> {
        StoreBilling {
            store: self.store,
            access: self.access,
            reader,
            products: self.products,
            allow_sandbox: self.allow_sandbox,
            sandbox_accounts: self.sandbox_accounts,
        }
    }
}

impl<Store: StorePurchases, Access: StoreEntitlements, Reader: StoreReader>
    StoreBilling<Store, Access, Reader>
{
    fn accepts_sandbox(&self, user: &MacroUserIdStr<'_>) -> bool {
        self.allow_sandbox
            && self
                .sandbox_accounts
                .iter()
                .any(|id| id == "*" || id.eq_ignore_ascii_case(user.as_ref()))
    }

    /// The products on sale.
    pub fn products(&self) -> &StoreProducts {
        &self.products
    }

    /// The caller's own purchase, sent by the app after the store sheet or on
    /// restore: it must carry the caller's account token.
    pub async fn apply_for_caller(
        &self,
        caller: &MacroUserIdStr<'_>,
        facts: &PurchaseFacts,
        now: DateTime<Utc>,
    ) -> Result<Outcome, StoreBillingError> {
        let payer = self
            .access
            .payer_id(caller)
            .await?
            .ok_or(StoreBillingError::NoAccount)?;
        check_owner(facts, payer)?;
        self.apply(caller, facts, now).await.map(Outcome::Applied)
    }

    /// A purchase named by the store itself (a verified webhook or a Pub/Sub
    /// message, re-read from the store): its account is the one already stored
    /// for the lineage, else the one its token names.
    pub async fn apply_notification(
        &self,
        notification_id: &str,
        facts: &PurchaseFacts,
        now: DateTime<Utc>,
    ) -> Result<Outcome, StoreBillingError> {
        if !self
            .store
            .begin_notification(facts.platform, notification_id)
            .await?
        {
            return Ok(Outcome::Duplicate);
        }
        let result = self.apply_named(facts, now).await;
        match &result {
            // Done, or can never apply: either way a redelivery changes nothing.
            Ok(_) | Err(StoreBillingError::Refused(_)) => {
                self.store
                    .finish_notification(facts.platform, notification_id)
                    .await?;
            }
            // The store redelivers; a half-applied event must not look done.
            Err(_) => {
                self.store
                    .forget_notification(facts.platform, notification_id)
                    .await?;
            }
        }
        result
    }

    /// The account's id as the store sees it: the account token the app
    /// passes to the purchase sheet.
    pub async fn account_token(
        &self,
        caller: &MacroUserIdStr<'_>,
    ) -> Result<Option<Uuid>, StoreBillingError> {
        Ok(self.access.payer_id(caller).await?)
    }

    /// Whether a credit pack can be bought now: wallet credits need a paid
    /// plan, and a pack bought without one could not be booked.
    pub async fn can_buy_credits(
        &self,
        user: &MacroUserIdStr<'_>,
    ) -> Result<bool, StoreBillingError> {
        Ok(self.access.can_hold_credits(user).await?)
    }

    /// The caller's plan bought in a phone app, as the billing screen reads
    /// it; `None` when they hold none.
    pub async fn status(
        &self,
        user: &MacroUserIdStr<'_>,
        now: DateTime<Utc>,
    ) -> Result<Option<SubscriptionStatus>, StoreBillingError> {
        let Some(live) = self.store.live_plan(user.as_ref(), now).await? else {
            return Ok(None);
        };
        Ok(Some(SubscriptionStatus {
            renewal_date: live.expires_at,
            interval: match self.products.interval(&live.product_id) {
                Some("year") => Some(BillingInterval::Year),
                _ => Some(BillingInterval::Month),
            },
            trial_end: live.trial.then_some(live.expires_at).flatten(),
            provider: Some(match live.platform {
                Platform::Apple => BillingProvider::Apple,
                Platform::Google => BillingProvider::Google,
            }),
            ..SubscriptionStatus::default()
        }))
    }

    /// The stored lineage, if any.
    pub async fn lookup(
        &self,
        platform: Platform,
        store_ref: &str,
    ) -> Result<Option<StoredPurchase>, StoreBillingError> {
        Ok(self.store.get(platform, store_ref).await?)
    }

    async fn apply_named(
        &self,
        facts: &PurchaseFacts,
        now: DateTime<Utc>,
    ) -> Result<Outcome, StoreBillingError> {
        let stored = self.store.get(facts.platform, &facts.store_ref).await?;
        let user_id = match stored {
            Some(stored) => stored.user_id,
            None => {
                let named = match facts.account_token.as_deref().map(str::parse::<Uuid>) {
                    Some(Ok(token)) => self.access.user_for_payer(token).await?,
                    _ => None,
                };
                match named {
                    Some(user_id) => user_id,
                    None => return Ok(Outcome::Unmatched),
                }
            }
        };
        let user = parse_user(&user_id)?;
        // A token on the event must be the stored account's own.
        if facts.account_token.is_some()
            && let Some(payer) = self.access.payer_id(&user).await?
        {
            check_owner(facts, payer)?;
        }
        self.apply(&user, facts, now).await.map(Outcome::Applied)
    }

    /// Revokes plans whose paid period ended without a renewal notice, after
    /// a grace period for a late one. A row that fails is left for the next
    /// round; the others still end.
    pub async fn sweep(&self, now: DateTime<Utc>) -> Result<usize, StoreBillingError> {
        let mut revoked = 0;
        for lapsed in self.store.lapsed(now - SWEEP_GRACE).await? {
            match self.recheck_then_end(&lapsed, now).await {
                Ok(true) => revoked += 1,
                Ok(false) => {}
                Err(error) => {
                    tracing::warn!(error = ?error, "could not end a lapsed store plan; retrying next round");
                }
            }
        }
        Ok(revoked)
    }

    /// Asks the store before ending a plan it may have renewed without a
    /// notice we received; a store that says it is live applies that instead.
    async fn recheck_then_end(
        &self,
        lapsed: &StoredPurchase,
        now: DateTime<Utc>,
    ) -> Result<bool, StoreBillingError> {
        if let Some(fresh) = self.reader.current(lapsed, now).await?
            && matches!(fresh.state, StoreState::Active | StoreState::Grace)
            && fresh.expires_at.is_none_or(|until| until > now)
        {
            let user = parse_user(&lapsed.user_id)?;
            check_owner_matches(&fresh, lapsed)?;
            self.apply(&user, &fresh, now).await?;
            return Ok(false);
        }
        self.end_lapsed(lapsed, now).await
    }

    async fn end_lapsed(
        &self,
        lapsed: &StoredPurchase,
        now: DateTime<Utc>,
    ) -> Result<bool, StoreBillingError> {
        let Some(ProductKind::Plan(tier)) = self.products.kind(&lapsed.product_id) else {
            return Ok(false);
        };
        let _lineage = self
            .store
            .lock_lineage(lapsed.platform, &lapsed.store_ref)
            .await?;
        // A renewal may have landed since the list was read.
        let Some(current) = self.store.get(lapsed.platform, &lapsed.store_ref).await? else {
            return Ok(false);
        };
        if !matches!(current.state, StoreState::Active | StoreState::Grace)
            || current
                .expires_at
                .is_none_or(|until| until > now - SWEEP_GRACE)
        {
            return Ok(false);
        }
        let user = parse_user(&current.user_id)?;
        self.release_tier(
            &user,
            current.platform,
            &current.store_ref,
            RoleStatus::Canceled,
            tier,
            now,
        )
        .await?;
        self.store
            .update(&PurchaseUpdate {
                id: current.id,
                product_id: current.product_id.clone(),
                state: StoreState::Expired,
                expires_at: current.expires_at,
                event_at: now.max(current.last_event_at),
                trial: current.trial,
                credits_granted: current.credits_granted,
                credits_reversed: current.credits_reversed,
            })
            .await?;
        Ok(true)
    }

    /// Ends `tier` for the account unless another live plan pays for it. A
    /// PayPal plan (tier unknown here) always keeps access; another store plan
    /// of the same or a higher tier keeps it; a lower one takes over.
    async fn release_tier(
        &self,
        user: &MacroUserIdStr<'_>,
        platform: Platform,
        store_ref: &str,
        status: RoleStatus,
        tier: ProductTier,
        now: DateTime<Utc>,
    ) -> Result<(), StoreBillingError> {
        let others = self
            .access
            .other_live_plans(user, platform, store_ref, now)
            .await?;
        if others.paypal {
            return Ok(());
        }
        let best = others
            .store_products
            .iter()
            .filter_map(|product| match self.products.kind(product) {
                Some(ProductKind::Plan(other)) => Some(other),
                _ => None,
            })
            .max_by_key(|other| tier_rank(*other));
        match best {
            Some(other) if tier_rank(other) >= tier_rank(tier) => {}
            Some(other) => {
                self.access.revoke(user, status, tier).await?;
                self.access.grant(user, other).await?;
            }
            None => self.access.revoke(user, status, tier).await?,
        }
        Ok(())
    }

    async fn apply(
        &self,
        user: &MacroUserIdStr<'_>,
        facts: &PurchaseFacts,
        now: DateTime<Utc>,
    ) -> Result<Decision, StoreBillingError> {
        if facts.environment == Environment::Sandbox && !self.accepts_sandbox(user) {
            return Err(Refusal::Sandbox.into());
        }
        let kind = self
            .products
            .kind(&facts.product_id)
            .ok_or_else(|| Refusal::UnknownProduct(facts.product_id.clone()))?;
        let _lineage = self
            .store
            .lock_lineage(facts.platform, &facts.store_ref)
            .await?;
        let mut stored = self.store.get(facts.platform, &facts.store_ref).await?;
        if stored.is_none() {
            self.store
                .insert(&NewPurchase {
                    id: Uuid::now_v7(),
                    platform: facts.platform,
                    store_ref: facts.store_ref.clone(),
                    user_id: user.as_ref().to_owned(),
                    product_id: facts.product_id.clone(),
                    kind,
                    environment: facts.environment,
                    state: StoreState::Pending,
                    trial: false,
                    expires_at: None,
                    event_at: facts.event_at - chrono::Duration::seconds(1),
                })
                .await?;
            // Whoever stored it first owns it: read it back either way.
            stored = self.store.get(facts.platform, &facts.store_ref).await?;
        }
        let stored =
            stored.ok_or_else(|| PortError::new(anyhow::anyhow!("purchase row missing")))?;
        if stored.user_id != user.as_ref() {
            return Err(Refusal::AlreadyLinked(facts.store_ref.clone()).into());
        }

        let has_trialed = self.access.has_trialed(user).await?;
        let decision = decide(facts, Some(&stored), &self.products, has_trialed, now)?;
        let mut update = PurchaseUpdate {
            id: stored.id,
            product_id: stored.product_id.clone(),
            state: stored.state,
            expires_at: stored.expires_at,
            event_at: stored.last_event_at,
            trial: stored.trial,
            credits_granted: stored.credits_granted,
            credits_reversed: stored.credits_reversed,
        };
        if facts.event_at >= stored.last_event_at {
            update.product_id = facts.product_id.clone();
            update.state = facts.state;
            update.expires_at = facts.expires_at;
            update.event_at = facts.event_at;
            update.trial = stored.trial || facts.trial;
        }

        match &decision {
            Decision::Ignore => {}
            Decision::Grant {
                tier,
                started_trial,
            } => {
                // A plan moving to another tier first drops the old one.
                if let Some(ProductKind::Plan(old)) = self.products.kind(&stored.product_id)
                    && old != *tier
                    && stored.is_live(now)
                {
                    self.access.revoke(user, RoleStatus::Canceled, old).await?;
                }
                self.access.grant(user, *tier).await?;
                if *started_trial {
                    self.access.mark_trialed(user).await?;
                }
            }
            Decision::Revoke { status, tier } => {
                self.release_tier(
                    user,
                    facts.platform,
                    &facts.store_ref,
                    status.clone(),
                    *tier,
                    now,
                )
                .await?;
            }
            Decision::GrantCredits { ledger_id, cents } => {
                if !self.access.can_hold_credits(user).await? {
                    return Err(Refusal::PlanRequired.into());
                }
                self.access
                    .grant_credits(
                        user,
                        *ledger_id,
                        *cents,
                        &format!("store:{}:{}", facts.platform.as_str(), facts.transaction_id),
                    )
                    .await?;
                update.credits_granted = true;
            }
            Decision::ReverseCredits { ledger_id, cents } => {
                let granted = ledger_id_of_grant(facts);
                self.access
                    .reverse_credits(
                        granted,
                        *ledger_id,
                        *cents,
                        &format!(
                            "store:{}:{}:refund",
                            facts.platform.as_str(),
                            facts.transaction_id
                        ),
                    )
                    .await?;
                update.credits_reversed = true;
            }
        }
        self.store.update(&update).await?;
        Ok(decision)
    }
}

/// A fresh read must be of the lineage it was asked about.
fn check_owner_matches(
    fresh: &PurchaseFacts,
    stored: &StoredPurchase,
) -> Result<(), StoreBillingError> {
    if fresh.platform == stored.platform && fresh.store_ref == stored.store_ref {
        Ok(())
    } else {
        Err(PortError::new(anyhow::anyhow!("store returned another purchase")).into())
    }
}

fn ledger_id_of_grant(facts: &PurchaseFacts) -> Uuid {
    ledger_id(facts.platform, &facts.transaction_id, false)
}

/// One sweep round in its own span, recording the count and any failure.
#[tracing::instrument(name = "store_billing.sweep", skip_all, fields(revoked = tracing::field::Empty))]
pub(crate) async fn sweep_round<
    Store: StorePurchases,
    Access: StoreEntitlements,
    Reader: StoreReader,
>(
    billing: &StoreBilling<Store, Access, Reader>,
) -> Result<usize, StoreBillingError> {
    let revoked = billing
        .sweep(Utc::now())
        .await
        .inspect_err(|error| tracing::error!(error = ?error, "store plan sweep failed"))?;
    tracing::Span::current().record("revoked", revoked);
    Ok(revoked)
}
