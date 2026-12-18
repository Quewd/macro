//! Personal plans paid through PayPal Subscriptions: checkout (with the
//! 30-day Premium trial as a PayPal plan whose first cycle is free), status,
//! cancel, and keeping the subscriber's roles in step with PayPal.
//!
//! PayPal is the source of truth: a webhook or a return URL only names a
//! subscription; its state is always read back from PayPal before anything is
//! granted, and only the account we created it for gets the plan.

use std::{future::Future, num::NonZeroU64};

use chrono::{DateTime, Utc};
use quewd_user_id::user_id::MacroUserIdStr;
use roles_and_permissions::domain::model::{ProductTier, SubscriptionStatus as RoleStatus};
use teams::domain::model::{BillingCadence, SeatPlan};
use thiserror::Error;

use crate::domain::paypal_subscriptions::{
    self, Decision, PayPalPlans, PayPalStatus, PayPalSubscriptionFacts, Refusal, StoredSubscription,
};
use crate::service::subscription_checkout::{
    CheckoutGateway, CheckoutRequest, CheckoutTerms, SubscriptionHistory,
};
use crate::service::subscription_status::SubscriptionStatus;
use crate::service::subscription_status::billing::BillingInterval;

#[cfg(test)]
mod test;

/// At most this many awaiting-approval subscriptions are read per pending sync.
const PENDING_SYNC_LIMIT: usize = 3;

/// A checkout left awaiting approval this long is abandoned: PayPal's
/// approval link has long expired, so the sweep expires it.
const PENDING_APPROVAL_TTL: chrono::TimeDelta = chrono::TimeDelta::hours(24);

/// A subscription to create at PayPal.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewSubscription {
    /// The billing plan, `P-...`.
    pub plan_id: String,
    /// The payer's `macro_user` id; PayPal echoes it back as `custom_id`.
    pub custom_id: String,
    /// Seats.
    pub quantity: NonZeroU64,
    /// Where PayPal returns the buyer after approval.
    pub return_url: String,
    /// Where PayPal returns the buyer after cancelling approval.
    pub cancel_url: String,
    /// `PayPal-Request-Id`: repeats of one request create one subscription.
    pub request_id: String,
}

/// A created subscription and the page where the buyer approves it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreatedSubscription {
    /// `I-...`.
    pub id: String,
    /// PayPal's approval page.
    pub approve_url: String,
}

/// The transmission headers PayPal signs a webhook with.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WebhookSignature {
    /// `PAYPAL-AUTH-ALGO`.
    pub auth_algo: String,
    /// `PAYPAL-CERT-URL`.
    pub cert_url: String,
    /// `PAYPAL-TRANSMISSION-ID`.
    pub transmission_id: String,
    /// `PAYPAL-TRANSMISSION-SIG`.
    pub transmission_sig: String,
    /// `PAYPAL-TRANSMISSION-TIME`.
    pub transmission_time: String,
}

/// PayPal's REST API.
/// Cloned into background tasks that must finish after a request ends.
pub trait PayPalApi: Clone + Send + Sync + 'static {
    /// Adapter error retaining the original failure.
    type Error: std::error::Error + Send + Sync + 'static;

    /// Create a subscription awaiting the buyer's approval.
    fn create_subscription(
        &self,
        request: &NewSubscription,
    ) -> impl Future<Output = Result<CreatedSubscription, Self::Error>> + Send;
    /// Read a subscription; `None` when PayPal has no such subscription.
    fn subscription(
        &self,
        id: &str,
    ) -> impl Future<Output = Result<Option<PayPalSubscriptionFacts>, Self::Error>> + Send;
    /// Cancel a subscription.
    fn cancel(&self, id: &str) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// Refund in full every completed payment PayPal took for a
    /// subscription. Payments already refunded are skipped. Returns how many
    /// were refunded now.
    fn refund_payments(&self, id: &str) -> impl Future<Output = Result<usize, Self::Error>> + Send;
    /// Ask PayPal to bill `quantity` units from now on. PayPal needs the
    /// buyer's consent for that: returns the page where they give it, or
    /// `None` when PayPal applied it without one.
    fn revise_quantity(
        &self,
        id: &str,
        quantity: NonZeroU64,
        return_url: &str,
        cancel_url: &str,
    ) -> impl Future<Output = Result<Option<String>, Self::Error>> + Send;
    /// Whether PayPal signed this webhook body for our webhook.
    fn verify_webhook(
        &self,
        signature: &WebhookSignature,
        body: &str,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
}

/// What we keep about each PayPal subscription.
/// Cloned into background tasks that must finish after a request ends.
pub trait PayPalStore: Clone + Send + Sync + 'static {
    /// Adapter error retaining the original failure.
    type Error: std::error::Error + Send + Sync + 'static;

    /// Record a subscription we just created, awaiting approval.
    fn insert(
        &self,
        row: &StoredSubscription,
    ) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// One subscription.
    fn get(
        &self,
        id: &str,
    ) -> impl Future<Output = Result<Option<StoredSubscription>, Self::Error>> + Send;
    /// Every subscription of an account, newest first.
    fn for_user(
        &self,
        user_id: &str,
    ) -> impl Future<Output = Result<Vec<StoredSubscription>, Self::Error>> + Send;
    /// Every subscription bought for a team's seats, newest first.
    fn for_team(
        &self,
        team_id: &uuid::Uuid,
    ) -> impl Future<Output = Result<Vec<StoredSubscription>, Self::Error>> + Send;
    /// Live team subscriptions whose team was deleted: they pay for nothing.
    fn orphaned(&self)
    -> impl Future<Output = Result<Vec<StoredSubscription>, Self::Error>> + Send;
    /// Subscriptions marked duplicate that are not yet cancelled: their
    /// cancel and refund were cut off and are retried.
    fn unsettled_duplicates(
        &self,
    ) -> impl Future<Output = Result<Vec<StoredSubscription>, Self::Error>> + Send;
    /// Held while one account's PayPal state is read and changed.
    type Guard: Send;
    /// Wait for, then hold, the account's billing lock until the guard is
    /// dropped: syncs, sweeps and cancels for one account run one at a time,
    /// so none acts on what another is changing.
    fn lock(&self, user_id: &str) -> impl Future<Output = Result<Self::Guard, Self::Error>> + Send;
    /// Save a subscription's latest state.
    fn save(
        &self,
        row: &StoredSubscription,
    ) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// Cancelled subscriptions whose kept access ended by `now` and whose
    /// subscriber still holds it.
    fn ended(
        &self,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<Vec<StoredSubscription>, Self::Error>> + Send;
    /// Subscriptions still awaiting approval that were created before
    /// `before`, oldest first.
    fn stale_pending(
        &self,
        before: DateTime<Utc>,
    ) -> impl Future<Output = Result<Vec<StoredSubscription>, Self::Error>> + Send;
}

/// The subscriber-side effects: roles and the used-trial flag.
pub trait SubscriberAccess: Send + Sync {
    /// Adapter error retaining the original failure.
    type Error: std::error::Error + Send + Sync + 'static;

    /// Grant the subscriber role and `tier`.
    fn grant(
        &self,
        user: &MacroUserIdStr<'_>,
        tier: ProductTier,
    ) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// Remove the subscriber role and `tier`.
    fn revoke(
        &self,
        user: &MacroUserIdStr<'_>,
        status: RoleStatus,
        tier: ProductTier,
    ) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// Mark the team paying, bill every member's seat at `plan` and stamp
    /// their seat roles.
    fn grant_team(
        &self,
        team_id: &uuid::Uuid,
        plan: SeatPlan,
    ) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// Remove the team's seat roles and mark it not paying.
    fn revoke_team(
        &self,
        team_id: &uuid::Uuid,
    ) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// Record that the account used its introductory trial.
    fn mark_trialed(
        &self,
        user: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// Whether the account already used a trial (on any provider).
    fn has_trialed(
        &self,
        user: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// Whether the account holds a live plan bought in a phone app, which
    /// keeps its access when a PayPal subscription ends.
    fn has_live_store_plan(
        &self,
        user: &MacroUserIdStr<'_>,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// The account's `macro_user` id: what PayPal is told the subscription
    /// is for (never the email).
    fn payer_id(
        &self,
        user: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<Option<uuid::Uuid>, Self::Error>> + Send;
    /// The account's Stripe subscriptions: one live blocks a PayPal
    /// checkout, and any past one means no second trial.
    fn stripe_history(
        &self,
        user: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<SubscriptionHistory, Self::Error>> + Send;
    /// The seats a team bills: one per member.
    fn seat_count(
        &self,
        team_id: &uuid::Uuid,
    ) -> impl Future<Output = Result<u64, Self::Error>> + Send;
}

/// A team subscription's billed seats against the team's members.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SeatSync {
    /// Seats PayPal bills now.
    pub billed: u64,
    /// Seats the team has.
    pub members: u64,
    /// Where the owner approves the new seat count, when PayPal needs it.
    pub approve_url: Option<String>,
}

/// What can go wrong; callers tell these apart.
#[derive(Debug, Error)]
pub enum PayPalBillingError {
    /// The plan is not sold at that interval through PayPal.
    #[error("This plan is not available yet")]
    PlanUnavailable,
    /// The account has no PayPal subscription to act on.
    #[error("No active subscription")]
    NoSubscription,
    /// The subscription is not this account's, or sells an unknown plan.
    #[error(transparent)]
    Refused(#[from] Refusal),
    /// The webhook signature did not verify.
    #[error("invalid paypal webhook signature")]
    InvalidSignature,
    /// PayPal failed or answered something unusable.
    #[error("PayPal request failed")]
    Upstream(#[source] anyhow::Error),
    /// Our storage or the roles domain failed.
    #[error("Internal server error")]
    Internal(#[source] anyhow::Error),
}

fn upstream(error: impl std::error::Error + Send + Sync + 'static) -> PayPalBillingError {
    PayPalBillingError::Upstream(anyhow::Error::new(error))
}

fn internal(error: impl std::error::Error + Send + Sync + 'static) -> PayPalBillingError {
    PayPalBillingError::Internal(anyhow::Error::new(error))
}

/// The PayPal webhook events that change a subscription. Payment events name
/// their subscription as `billing_agreement_id`.
#[derive(Debug, serde::Deserialize)]
struct WebhookEvent {
    event_type: Option<String>,
    resource: Option<WebhookResource>,
}

#[derive(Debug, serde::Deserialize)]
struct WebhookResource {
    id: Option<String>,
    billing_agreement_id: Option<String>,
}

impl WebhookEvent {
    /// The subscription the event is about, when it is about one.
    fn subscription_id(self) -> Option<String> {
        let event_type = self.event_type?;
        let resource = self.resource?;
        if event_type.starts_with("BILLING.SUBSCRIPTION.") {
            resource.id
        } else if event_type.starts_with("PAYMENT.SALE.") {
            resource.billing_agreement_id
        } else {
            None
        }
    }
}

/// Personal-plan billing through PayPal.
pub struct PayPalBilling<A, S, U> {
    api: A,
    store: S,
    access: U,
    plans: PayPalPlans,
}

impl<A: PayPalApi, S: PayPalStore, U: SubscriberAccess> PayPalBilling<A, S, U> {
    /// Compose the service with its adapters and configured plans.
    pub fn new(api: A, store: S, access: U, plans: PayPalPlans) -> Self {
        Self {
            api,
            store,
            access,
            plans,
        }
    }

    /// Sync the caller's subscriptions still awaiting approval (newest few),
    /// for a return that did not carry the subscription id (the desktop app
    /// waits while checkout runs in the system browser). Returns whether the
    /// caller's plan is now granted by one of them.
    #[tracing::instrument(name = "billing.paypal.sync_pending", skip_all, fields(pending = tracing::field::Empty), err)]
    pub async fn sync_pending(
        &self,
        caller: &MacroUserIdStr<'_>,
        now: DateTime<Utc>,
    ) -> Result<bool, PayPalBillingError> {
        let pending: Vec<StoredSubscription> = self
            .store
            .for_user(caller.as_ref())
            .await
            .map_err(internal)?
            .into_iter()
            .filter(|row| {
                matches!(
                    row.status,
                    PayPalStatus::ApprovalPending | PayPalStatus::Approved
                )
            })
            .take(PENDING_SYNC_LIMIT)
            .collect();
        tracing::Span::current().record("pending", pending.len());
        let mut granted = false;
        for row in pending {
            // One failing row (a duplicate cancelled instead of granted, or
            // PayPal slow on it) never hides the others.
            let decision = match self.sync(Some(caller), &row.id, now).await {
                Ok(decision) => decision,
                Err(error) => {
                    tracing::warn!(subscription_id = %row.id, error = %error, "pending paypal subscription not applied");
                    continue;
                }
            };
            granted |= matches!(
                decision,
                Decision::Grant { .. } | Decision::KeepUntil { .. }
            );
        }
        Ok(granted)
    }

    /// Read PayPal's state for `subscription_id` and apply it. With `caller`,
    /// the subscription must be the caller's (the return from approval);
    /// without, it is applied for whichever account we created it for (a
    /// verified webhook). Returns the applied decision.
    #[tracing::instrument(name = "billing.paypal.sync", skip_all, fields(subscription_id = %subscription_id, decision = tracing::field::Empty), err)]
    pub async fn sync(
        &self,
        caller: Option<&MacroUserIdStr<'_>>,
        subscription_id: &str,
        now: DateTime<Utc>,
    ) -> Result<Decision, PayPalBillingError> {
        // Only subscriptions we created (and stored) grant anything.
        let Some(known) = self.store.get(subscription_id).await.map_err(internal)? else {
            return Err(Refusal::WrongOwner(subscription_id.to_owned()).into());
        };
        // Everything below reads and writes under the account's lock, and
        // reads PayPal inside it: the webhook, the buyer's return and the
        // sweeps never act on each other's half-applied state, and the
        // latest PayPal state is the one saved.
        let _guard = self.store.lock(&known.user_id).await.map_err(internal)?;
        self.sync_locked(caller, known, now).await
    }

    /// [`Self::sync`] for a caller already holding the account's lock.
    async fn sync_locked(
        &self,
        caller: Option<&MacroUserIdStr<'_>>,
        known: StoredSubscription,
        now: DateTime<Utc>,
    ) -> Result<Decision, PayPalBillingError> {
        let subscription_id = known.id.clone();
        let subscription_id = subscription_id.as_str();
        let Some(facts) = self
            .api
            .subscription(subscription_id)
            .await
            .map_err(upstream)?
        else {
            return Err(PayPalBillingError::NoSubscription);
        };
        let stored = self
            .store
            .get(subscription_id)
            .await
            .map_err(internal)?
            .unwrap_or(known);
        // Only to the account whose payer id PayPal echoes back.
        let owner = paypal_subscriptions::owner(&facts, &stored)?;
        if let Some(caller) = caller
            && caller.as_ref() != owner
        {
            return Err(Refusal::WrongOwner(facts.id).into());
        }
        let user = MacroUserIdStr::parse_from_str(owner)
            .map_err(|_| Refusal::WrongOwner(facts.id.clone()))?;

        let live = matches!(facts.status, PayPalStatus::Active | PayPalStatus::Suspended);
        // Cancelled as a duplicate: it grants nothing, and anything PayPal
        // took for it (a payment that landed after the cancel) goes back.
        if stored.duplicate {
            self.settle_duplicate(&facts.id, live).await?;
            return Err(Refusal::Duplicate(facts.id).into());
        }
        // Bought for a team that has since been deleted: it pays for nothing.
        if stored.for_team && stored.team_id.is_none() && live {
            self.api.cancel(&facts.id).await.map_err(upstream)?;
            self.save_ended(&stored, &facts).await?;
            return Ok(Decision::Ignore);
        }
        let mut decision = paypal_subscriptions::decide(&facts, Some(&stored), &self.plans, now)?;
        tracing::Span::current().record("decision", tracing::field::debug(&decision));
        if let Decision::Grant { started_trial, .. } = &decision
            && !stored.status.started()
        {
            // Two approved checkouts, or a second trial: never charge or
            // grant twice. Cancel the newcomer and refund what PayPal took
            // for it (a paid plan charges its first month on activation).
            let duplicate = (*started_trial
                && self.access.has_trialed(&user).await.map_err(internal)?)
                || self.would_double_pay(&stored, now).await?;
            if duplicate {
                // Marked first, so a cancel or refund cut off below is
                // found and finished by the duplicates sweep.
                self.store
                    .save(&StoredSubscription {
                        duplicate: true,
                        plan_id: facts.plan_id.clone(),
                        quantity: facts.quantity,
                        ..stored.clone()
                    })
                    .await
                    .map_err(internal)?;
                self.settle_duplicate(&facts.id, live).await?;
                return Err(Refusal::Duplicate(facts.id).into());
            }
        }
        // A late or replayed end of an old subscription never strips what a
        // newer live one pays for.
        if matches!(decision, Decision::Revoke { .. }) && self.others_live(&stored, now).await? {
            decision = Decision::Ignore;
        }
        self.apply(&user, &stored, &decision).await?;
        let access_until = match &decision {
            Decision::KeepUntil { until, .. } => Some(*until),
            _ => stored.access_until,
        };
        self.store
            .save(&StoredSubscription {
                id: facts.id.clone(),
                plan_id: facts.plan_id.clone(),
                status: facts.status,
                next_billing_time: facts.next_billing_time.or(stored.next_billing_time),
                access_until,
                quantity: facts.quantity,
                ..stored
            })
            .await
            .map_err(internal)?;
        Ok(decision)
    }

    /// Cancel a duplicate at PayPal, refund what it took and record it
    /// cancelled. Runs as its own task: a request dropped mid-way (the
    /// buyer closed the tab) never stops it half done.
    async fn settle_duplicate(&self, id: &str, live: bool) -> Result<(), PayPalBillingError> {
        let api = self.api.clone();
        let store = self.store.clone();
        let id = id.to_owned();
        tokio::spawn(async move {
            if live {
                api.cancel(&id).await.map_err(upstream)?;
            }
            api.refund_payments(&id).await.map_err(upstream)?;
            if let Some(row) = store.get(&id).await.map_err(internal)?
                && row.status != PayPalStatus::Cancelled
            {
                store
                    .save(&StoredSubscription {
                        status: PayPalStatus::Cancelled,
                        access_until: None,
                        duplicate: true,
                        ..row
                    })
                    .await
                    .map_err(internal)?;
            }
            Ok::<(), PayPalBillingError>(())
        })
        .await
        .map_err(internal)?
    }

    /// Finish duplicates whose cancel or refund was cut off. Returns how
    /// many were settled; one that fails is logged and retried next round.
    #[tracing::instrument(name = "billing.paypal.end_duplicates", skip_all, fields(ended = tracing::field::Empty), err)]
    pub async fn end_duplicates(&self) -> Result<usize, PayPalBillingError> {
        let rows = self.store.unsettled_duplicates().await.map_err(internal)?;
        let mut ended = 0;
        for row in rows {
            let result = async {
                let _guard = self.store.lock(&row.user_id).await.map_err(internal)?;
                let Some(row) = self.store.get(&row.id).await.map_err(internal)? else {
                    return Ok(false);
                };
                if !row.duplicate || row.status == PayPalStatus::Cancelled {
                    return Ok(false);
                }
                let live = match self.api.subscription(&row.id).await.map_err(upstream)? {
                    Some(facts) => {
                        matches!(facts.status, PayPalStatus::Active | PayPalStatus::Suspended)
                    }
                    None => false,
                };
                self.settle_duplicate(&row.id, live).await?;
                Ok::<bool, PayPalBillingError>(true)
            }
            .await;
            match result {
                Ok(true) => ended += 1,
                Ok(false) => {}
                Err(error) => {
                    tracing::warn!(subscription_id = %row.id, error = %error, "duplicate paypal subscription not settled; retried next round");
                }
            }
        }
        tracing::Span::current().record("ended", ended);
        Ok(ended)
    }

    /// Record a subscription we cancelled without granting anything.
    async fn save_ended(
        &self,
        stored: &StoredSubscription,
        facts: &PayPalSubscriptionFacts,
    ) -> Result<(), PayPalBillingError> {
        self.store
            .save(&StoredSubscription {
                status: PayPalStatus::Cancelled,
                access_until: None,
                plan_id: facts.plan_id.clone(),
                quantity: facts.quantity,
                ..stored.clone()
            })
            .await
            .map_err(internal)
    }

    /// Whether another live subscription already pays for this one's
    /// account (its plan or a team seat including it) or team.
    async fn would_double_pay(
        &self,
        row: &StoredSubscription,
        now: DateTime<Utc>,
    ) -> Result<bool, PayPalBillingError> {
        let mut rows = self.store.for_user(&row.user_id).await.map_err(internal)?;
        if let Some(team) = row.team_id.as_ref().filter(|_| row.for_team) {
            rows.extend(self.store.for_team(team).await.map_err(internal)?);
        }
        Ok(rows
            .iter()
            .any(|other| other.id != row.id && row.would_double_pay(other) && other.is_live(now)))
    }

    /// Whether another subscription paying for the same thing (the same
    /// team's seats, or the same account's plan) is live at `now`.
    async fn others_live(
        &self,
        row: &StoredSubscription,
        now: DateTime<Utc>,
    ) -> Result<bool, PayPalBillingError> {
        let rows = match (row.for_team, row.team_id.as_ref()) {
            (true, Some(team)) => self.store.for_team(team).await,
            (true, None) => return Ok(false),
            (false, _) => self.store.for_user(&row.user_id).await,
        }
        .map_err(internal)?;
        if rows
            .iter()
            .any(|other| other.id != row.id && row.same_scope(other) && other.is_live(now))
        {
            return Ok(true);
        }
        // A plan bought in a phone app pays for a personal account too.
        if !row.for_team
            && let Ok(user) = MacroUserIdStr::parse_from_str(&row.user_id)
        {
            return self
                .access
                .has_live_store_plan(&user, now)
                .await
                .map_err(internal);
        }
        Ok(false)
    }

    async fn apply(
        &self,
        user: &MacroUserIdStr<'_>,
        row: &StoredSubscription,
        decision: &Decision,
    ) -> Result<(), PayPalBillingError> {
        if let Decision::Grant {
            started_trial: true,
            ..
        } = decision
        {
            self.access.mark_trialed(user).await.map_err(internal)?;
        }
        // A team owner's subscription pays for the team's seats, and for
        // nothing once the team is gone.
        if row.for_team {
            let Some(team) = row.team_id.as_ref() else {
                return Ok(());
            };
            return match decision {
                Decision::Ignore => Ok(()),
                Decision::Grant { .. } | Decision::KeepUntil { .. } => {
                    // Every seat is billed at the plan bought.
                    let plan = self
                        .plans
                        .terms(&row.plan_id)
                        .ok_or_else(|| Refusal::UnknownPlan(row.id.clone()))?
                        .plan;
                    self.access.grant_team(team, plan).await.map_err(internal)
                }
                Decision::Revoke { .. } => self.access.revoke_team(team).await.map_err(internal),
            };
        }
        match decision {
            Decision::Ignore => Ok(()),
            // Live, or cancelled but still within what was paid for (or the
            // trial): the plan's tier.
            Decision::Grant { tier, .. } | Decision::KeepUntil { tier, .. } => self
                .access
                .grant(user, tier.clone())
                .await
                .map_err(internal),
            Decision::Revoke { status, tier } => self
                .access
                .revoke(user, status.clone(), tier.clone())
                .await
                .map_err(internal),
        }
    }

    /// Verify a webhook with PayPal, then sync the subscription it names.
    #[tracing::instrument(name = "billing.paypal.webhook", skip_all, err)]
    pub async fn webhook(
        &self,
        signature: &WebhookSignature,
        body: &str,
        now: DateTime<Utc>,
    ) -> Result<(), PayPalBillingError> {
        if !self
            .api
            .verify_webhook(signature, body)
            .await
            .map_err(upstream)?
        {
            return Err(PayPalBillingError::InvalidSignature);
        }
        let Some(subscription_id) = serde_json::from_str::<WebhookEvent>(body)
            .ok()
            .and_then(WebhookEvent::subscription_id)
        else {
            return Ok(());
        };
        match self.sync(None, &subscription_id, now).await {
            // Not one of ours (another app on the same PayPal account): done.
            Err(PayPalBillingError::Refused(refusal)) => {
                tracing::warn!(refusal = %refusal, "ignoring paypal webhook for a subscription we did not create");
                Ok(())
            }
            Err(PayPalBillingError::NoSubscription) => Ok(()),
            other => other.map(|_| ()),
        }
    }

    /// The caller's live (or paid-through) PayPal subscription.
    async fn live(
        &self,
        user: &MacroUserIdStr<'_>,
        now: DateTime<Utc>,
    ) -> Result<Option<StoredSubscription>, PayPalBillingError> {
        let rows = self.store.for_user(user.as_ref()).await.map_err(internal)?;
        Ok(rows.into_iter().find(|row| row.is_live(now)))
    }

    /// Whether the caller pays through PayPal now (a live or paid-through
    /// subscription); everyone else stays on Stripe's flows.
    pub async fn pays_with_paypal(
        &self,
        user: &MacroUserIdStr<'_>,
        now: DateTime<Utc>,
    ) -> Result<bool, PayPalBillingError> {
        Ok(self.live(user, now).await?.is_some())
    }

    /// Cancel the caller's subscription at PayPal. Access lasts until the end
    /// of the period (or trial) already granted.
    #[tracing::instrument(name = "billing.paypal.cancel", skip_all, err)]
    pub async fn cancel(
        &self,
        user: &MacroUserIdStr<'_>,
        now: DateTime<Utc>,
    ) -> Result<Decision, PayPalBillingError> {
        let row = self
            .live(user, now)
            .await?
            .filter(|row| row.status != PayPalStatus::Cancelled)
            .ok_or(PayPalBillingError::NoSubscription)?;
        let _guard = self.store.lock(&row.user_id).await.map_err(internal)?;
        let row = self
            .store
            .get(&row.id)
            .await
            .map_err(internal)?
            .filter(|row| row.status != PayPalStatus::Cancelled)
            .ok_or(PayPalBillingError::NoSubscription)?;
        // Never cancel at PayPal what the sync after it would refuse.
        let facts = self
            .api
            .subscription(&row.id)
            .await
            .map_err(upstream)?
            .ok_or(PayPalBillingError::NoSubscription)?;
        if paypal_subscriptions::owner(&facts, &row)? != user.as_ref() {
            return Err(Refusal::WrongOwner(row.id).into());
        }
        self.api.cancel(&row.id).await.map_err(upstream)?;
        self.sync_locked(Some(user), row, now).await
    }

    /// The caller's renewal date and trial end, for Settings → Billing.
    #[tracing::instrument(name = "billing.paypal.status", skip_all, err)]
    pub async fn status(
        &self,
        user: &MacroUserIdStr<'_>,
        now: DateTime<Utc>,
    ) -> Result<SubscriptionStatus, PayPalBillingError> {
        let Some(row) = self.live(user, now).await? else {
            return Ok(SubscriptionStatus::default());
        };
        let Some(facts) = self.api.subscription(&row.id).await.map_err(upstream)? else {
            return Ok(SubscriptionStatus::default());
        };
        let interval = self
            .plans
            .terms(&facts.plan_id)
            .map(|terms| match terms.interval {
                BillingCadence::Year => BillingInterval::Year,
                _ => BillingInterval::Month,
            });
        let cancelled = facts.status == PayPalStatus::Cancelled;
        Ok(SubscriptionStatus {
            renewal_date: if cancelled {
                None
            } else {
                facts.next_billing_time
            },
            interval,
            scheduled_change: None,
            trial_end: paypal_subscriptions::trial_end(&facts, &self.plans, now),
            billing: None,
            provider: Some(crate::service::subscription_status::BillingProvider::Paypal),
            cancels_at: cancelled.then_some(row.access_until).flatten(),
            billed_seats: row.for_team.then_some(u64::from(facts.quantity)),
            team_seats: match row.team_id.as_ref().filter(|_| row.for_team) {
                Some(team) => Some(self.access.seat_count(team).await.map_err(internal)?),
                None => None,
            },
        })
    }

    /// Revoke every cancelled subscription whose kept access has ended.
    /// Returns how many were revoked. A row that fails is logged and left
    /// for the next round; the others still end.
    #[tracing::instrument(name = "billing.paypal.end_cancelled", skip_all, fields(ended = tracing::field::Empty), err)]
    pub async fn end_cancelled(&self, now: DateTime<Utc>) -> Result<usize, PayPalBillingError> {
        let rows = self.store.ended(now).await.map_err(internal)?;
        let mut ended = 0;
        for row in rows {
            match self.end_one(&row.id, &row.user_id, now).await {
                Ok(true) => ended += 1,
                Ok(false) => {}
                Err(error) => {
                    tracing::warn!(subscription_id = %row.id, error = %error, "paypal access end failed; retried next round");
                }
            }
        }
        tracing::Span::current().record("ended", ended);
        Ok(ended)
    }

    /// End one cancelled subscription's kept access, under its account's
    /// lock and from its current row. Returns whether it ended.
    async fn end_one(
        &self,
        id: &str,
        user_id: &str,
        now: DateTime<Utc>,
    ) -> Result<bool, PayPalBillingError> {
        let _guard = self.store.lock(user_id).await.map_err(internal)?;
        let Some(row) = self.store.get(id).await.map_err(internal)? else {
            return Ok(false);
        };
        let ended = row.status == PayPalStatus::Cancelled
            && row.access_until.is_some_and(|until| until <= now);
        if !ended {
            return Ok(false);
        }
        let (Some(terms), Ok(user)) = (
            self.plans.terms(&row.plan_id),
            MacroUserIdStr::parse_from_str(&row.user_id),
        ) else {
            return Ok(false);
        };
        // Another live subscription still pays for it: keep the access.
        if !self.others_live(&row, now).await? {
            self.apply(
                &user,
                &row,
                &Decision::Revoke {
                    status: RoleStatus::Canceled,
                    tier: terms.plan.product_tier(),
                },
            )
            .await?;
        }
        self.store
            .save(&StoredSubscription {
                access_until: None,
                ..row
            })
            .await
            .map_err(internal)?;
        Ok(true)
    }

    /// Expire every checkout left awaiting approval for over a day, so
    /// abandoned checkouts stop counting as pending. One PayPal reports as
    /// approved after all (a return that never synced) is applied instead.
    /// Returns how many expired; one that fails is logged and retried next
    /// round.
    #[tracing::instrument(name = "billing.paypal.expire_pending", skip_all, fields(expired = tracing::field::Empty), err)]
    pub async fn expire_pending(&self, now: DateTime<Utc>) -> Result<usize, PayPalBillingError> {
        let rows = self
            .store
            .stale_pending(now - PENDING_APPROVAL_TTL)
            .await
            .map_err(internal)?;
        let mut expired = 0;
        for row in rows {
            match self.expire_one(row.id.clone(), &row.user_id, now).await {
                Ok(true) => expired += 1,
                Ok(false) => {}
                Err(error) => {
                    tracing::warn!(subscription_id = %row.id, error = %error, "stale paypal checkout not expired; retried next round");
                }
            }
        }
        tracing::Span::current().record("expired", expired);
        Ok(expired)
    }

    /// Expire one abandoned checkout, under its account's lock and from its
    /// current row. Returns whether it expired.
    async fn expire_one(
        &self,
        id: String,
        user_id: &str,
        now: DateTime<Utc>,
    ) -> Result<bool, PayPalBillingError> {
        let _guard = self.store.lock(user_id).await.map_err(internal)?;
        let Some(row) = self.store.get(&id).await.map_err(internal)? else {
            return Ok(false);
        };
        if row.status != PayPalStatus::ApprovalPending {
            return Ok(false);
        }
        let facts = self.api.subscription(&id).await.map_err(upstream)?;
        if facts
            .as_ref()
            .is_some_and(|facts| facts.status != PayPalStatus::ApprovalPending)
        {
            self.sync_locked(None, row, now).await?;
            return Ok(false);
        }
        self.store
            .save(&StoredSubscription {
                status: PayPalStatus::Expired,
                ..row
            })
            .await
            .map_err(internal)?;
        Ok(true)
    }

    /// Cancel at PayPal every live subscription whose team was deleted, so
    /// it stops charging. Returns how many were cancelled; one that fails is
    /// logged and retried next round.
    #[tracing::instrument(name = "billing.paypal.end_orphaned", skip_all, fields(ended = tracing::field::Empty), err)]
    pub async fn end_orphaned(&self) -> Result<usize, PayPalBillingError> {
        let rows = self.store.orphaned().await.map_err(internal)?;
        let ended = self
            .end_orphans(rows.into_iter().map(|row| (row.id, row.user_id)).collect())
            .await;
        tracing::Span::current().record("ended", ended);
        Ok(ended)
    }

    /// The owner's live team subscriptions, read before their team is
    /// deleted: after the delete, [`Self::end_team_subscriptions`] cancels
    /// these and no others.
    pub async fn team_subscriptions(
        &self,
        owner: &MacroUserIdStr<'_>,
    ) -> Result<Vec<(String, String)>, PayPalBillingError> {
        Ok(self
            .store
            .for_user(owner.as_ref())
            .await
            .map_err(internal)?
            .into_iter()
            .filter(|row| {
                row.for_team
                    && row.team_id.is_some()
                    && matches!(row.status, PayPalStatus::Active | PayPalStatus::Suspended)
            })
            .map(|row| (row.id, row.user_id))
            .collect())
    }

    /// Cancel these subscriptions (`(id, user_id)`) where their team is now
    /// gone. Returns how many were cancelled.
    #[tracing::instrument(name = "billing.paypal.end_team_subscriptions", skip_all, fields(ended = tracing::field::Empty))]
    pub async fn end_team_subscriptions(&self, ids: Vec<(String, String)>) -> usize {
        let ended = self.end_orphans(ids).await;
        tracing::Span::current().record("ended", ended);
        ended
    }

    /// Cancel each subscription that, read again under its account's lock,
    /// is still live and bought for a team that no longer exists. Saved
    /// from that fresh row, so nothing written meanwhile is lost.
    async fn end_orphans(&self, ids: Vec<(String, String)>) -> usize {
        let mut ended = 0;
        for (id, user_id) in ids {
            let result = async {
                let _guard = self.store.lock(&user_id).await.map_err(internal)?;
                let Some(row) = self.store.get(&id).await.map_err(internal)? else {
                    return Ok(false);
                };
                let orphaned = row.for_team
                    && row.team_id.is_none()
                    && matches!(row.status, PayPalStatus::Active | PayPalStatus::Suspended);
                if !orphaned {
                    return Ok(false);
                }
                self.api.cancel(&row.id).await.map_err(upstream)?;
                self.store
                    .save(&StoredSubscription {
                        status: PayPalStatus::Cancelled,
                        access_until: None,
                        ..row
                    })
                    .await
                    .map_err(internal)?;
                Ok::<bool, PayPalBillingError>(true)
            }
            .await;
            match result {
                Ok(true) => ended += 1,
                Ok(false) => {}
                Err(error) => {
                    tracing::warn!(subscription_id = %id, error = %error, "deleted team's paypal subscription not cancelled; retried next round");
                }
            }
        }
        ended
    }

    /// Bill the owner's team subscription for one seat per member, as Stripe
    /// does when members join or leave. PayPal asks the owner to approve a
    /// new seat count: the returned page is where they do.
    #[tracing::instrument(name = "billing.paypal.sync_seats", skip_all, fields(billed = tracing::field::Empty, members = tracing::field::Empty), err)]
    pub async fn sync_seats(
        &self,
        owner: &MacroUserIdStr<'_>,
        return_url: &str,
        cancel_url: &str,
        now: DateTime<Utc>,
    ) -> Result<SeatSync, PayPalBillingError> {
        let _guard = self.store.lock(owner.as_ref()).await.map_err(internal)?;
        let row = self
            .store
            .for_user(owner.as_ref())
            .await
            .map_err(internal)?
            .into_iter()
            .find(|row| {
                row.for_team
                    && row.team_id.is_some()
                    && matches!(row.status, PayPalStatus::Active | PayPalStatus::Suspended)
                    && row.is_live(now)
            })
            .ok_or(PayPalBillingError::NoSubscription)?;
        let Some(team) = row.team_id.as_ref() else {
            return Err(PayPalBillingError::NoSubscription);
        };
        let facts = self
            .api
            .subscription(&row.id)
            .await
            .map_err(upstream)?
            .ok_or(PayPalBillingError::NoSubscription)?;
        let billed = u64::from(facts.quantity);
        let members = self.access.seat_count(team).await.map_err(internal)?;
        let span = tracing::Span::current();
        span.record("billed", billed);
        span.record("members", members);
        let Some(seats) = NonZeroU64::new(members).filter(|seats| seats.get() != billed) else {
            return Ok(SeatSync {
                billed,
                members,
                approve_url: None,
            });
        };
        let approve_url = self
            .api
            .revise_quantity(&row.id, seats, return_url, cancel_url)
            .await
            .map_err(upstream)?;
        Ok(SeatSync {
            billed,
            members,
            approve_url,
        })
    }

    /// The configured plans.
    pub fn plans(&self) -> &PayPalPlans {
        &self.plans
    }
}

/// Checkout through PayPal, for [`crate::service::subscription_checkout::CheckoutService`].
/// The billing customer is the account itself: PayPal needs none made first.
/// Implemented on the shared handle so checkout and sync use one service.
impl<A: PayPalApi, S: PayPalStore, U: SubscriberAccess> CheckoutGateway
    for std::sync::Arc<PayPalBilling<A, S, U>>
{
    type Customer = String;
    type Promotion = std::convert::Infallible;
    type Error = PayPalBillingError;

    async fn customer(&self, user: &MacroUserIdStr<'_>) -> Result<Option<String>, Self::Error> {
        Ok(Some(user.as_ref().to_owned()))
    }

    async fn history(&self, customer: &String) -> Result<SubscriptionHistory, Self::Error> {
        let rows = self.store.for_user(customer).await.map_err(internal)?;
        let mut history = paypal_subscriptions::history(&rows, Utc::now());
        let user = MacroUserIdStr::parse_from_str(customer)
            .map_err(|error| PayPalBillingError::Internal(anyhow::anyhow!("{error:?}")))?;
        history.has_previous_subscription |=
            self.access.has_trialed(&user).await.map_err(internal)?;
        // A Stripe subscription counts too: a live one blocks this checkout,
        // and any past one rules out a second trial.
        let stripe = self.access.stripe_history(&user).await.map_err(internal)?;
        history.has_existing_subscription |= stripe.has_existing_subscription;
        history.has_previous_subscription |= stripe.has_previous_subscription;
        Ok(history)
    }

    async fn invite_promotion(
        &self,
        _user: &MacroUserIdStr<'_>,
    ) -> Result<Option<String>, Self::Error> {
        // Invite offers are Stripe promotion codes; PayPal has none.
        Ok(None)
    }

    async fn promotion(&self, _code: &str) -> Result<Option<Self::Promotion>, Self::Error> {
        Ok(None)
    }

    async fn create_session(
        &self,
        customer: String,
        request: CheckoutRequest<'_>,
        terms: CheckoutTerms,
        _promotion: Option<Self::Promotion>,
    ) -> Result<String, Self::Error> {
        // A team owner buys one seat per member; the team is applied on grant.
        let team_id = request
            .metadata
            .get("team_id")
            .map(|team| uuid::Uuid::parse_str(team))
            .transpose()
            .map_err(|error| PayPalBillingError::Internal(error.into()))?;
        let plan_id = self
            .plans
            .plan_id(
                request.plan,
                request.interval,
                terms == CheckoutTerms::Trial,
            )
            .ok_or(PayPalBillingError::PlanUnavailable)?
            .to_owned();
        let user = MacroUserIdStr::parse_from_str(&customer)
            .map_err(|error| PayPalBillingError::Internal(anyhow::anyhow!("{error:?}")))?;
        let payer = self
            .access
            .payer_id(&user)
            .await
            .map_err(internal)?
            .ok_or_else(|| {
                PayPalBillingError::Internal(anyhow::anyhow!("account has no macro_user"))
            })?;
        let quantity = u32::try_from(request.seats.get())
            .map_err(|error| PayPalBillingError::Internal(error.into()))?;
        // A pending subscription bills nothing until the buyer approves it, so
        // a fresh request id per checkout can at worst leave an abandoned one.
        let created = self
            .api
            .create_subscription(&NewSubscription {
                plan_id: plan_id.clone(),
                custom_id: payer.to_string(),
                quantity: request.seats,
                return_url: request.success_url,
                cancel_url: request.cancel_url,
                request_id: uuid::Uuid::now_v7().to_string(),
            })
            .await
            .map_err(upstream)?;
        self.store
            .insert(&StoredSubscription {
                id: created.id,
                user_id: customer,
                plan_id,
                status: PayPalStatus::ApprovalPending,
                next_billing_time: None,
                access_until: None,
                payer,
                for_team: team_id.is_some(),
                team_id,
                quantity,
                duplicate: false,
            })
            .await
            .map_err(internal)?;
        Ok(created.approve_url)
    }
}
