//! Personal plans paid through PayPal Subscriptions: checkout (with the
//! 30-day Premium trial as a PayPal plan whose first cycle is free), status,
//! cancel, and keeping the subscriber's roles in step with PayPal.
//!
//! PayPal is the source of truth: a webhook or a return URL only names a
//! subscription; its state is always read back from PayPal before anything is
//! granted, and only the account we created it for gets the plan.

use std::{future::Future, num::NonZeroU64};

use chrono::{DateTime, Utc};
use macro_user_id::user_id::MacroUserIdStr;
use roles_and_permissions::domain::model::{ProductTier, SubscriptionStatus as RoleStatus};
use teams::domain::model::BillingCadence;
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

/// A subscription to create at PayPal.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewSubscription {
    /// The billing plan, `P-...`.
    pub plan_id: String,
    /// The account it is for; PayPal echoes it back as `custom_id`.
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
pub trait PayPalApi: Send + Sync {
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
    /// Whether PayPal signed this webhook body for our webhook.
    fn verify_webhook(
        &self,
        signature: &WebhookSignature,
        body: &str,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
}

/// What we keep about each PayPal subscription.
pub trait PayPalStore: Send + Sync {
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
    /// Mark the team paying and stamp every member's seat roles.
    fn grant_team(
        &self,
        team_id: &uuid::Uuid,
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
            let decision = self.sync(Some(caller), &row.id, now).await?;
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
        let stored = self.store.get(subscription_id).await.map_err(internal)?;
        let Some(facts) = self
            .api
            .subscription(subscription_id)
            .await
            .map_err(upstream)?
        else {
            return Err(PayPalBillingError::NoSubscription);
        };
        let owner = paypal_subscriptions::owner(&facts, stored.as_ref())?;
        if let Some(caller) = caller
            && caller.as_ref() != owner
        {
            return Err(Refusal::WrongOwner(facts.id).into());
        }
        // Only subscriptions we created (and stored) grant anything: a
        // custom_id alone could be set by anyone who can create a
        // subscription on our plans.
        let Some(stored) = stored else {
            return Err(Refusal::WrongOwner(facts.id).into());
        };
        let decision = paypal_subscriptions::decide(&facts, Some(&stored), &self.plans, now)?;
        tracing::Span::current().record("decision", tracing::field::debug(&decision));
        let user = MacroUserIdStr::parse_from_str(&owner)
            .map_err(|_| Refusal::WrongOwner(facts.id.clone()))?;
        self.apply(&user, stored.team_id.as_ref(), &decision)
            .await?;
        let access_until = match &decision {
            Decision::KeepUntil { until, .. } => Some(*until),
            _ => stored.access_until,
        };
        self.store
            .save(&StoredSubscription {
                id: facts.id.clone(),
                user_id: stored.user_id.clone(),
                plan_id: facts.plan_id.clone(),
                status: facts.status,
                next_billing_time: facts.next_billing_time.or(stored.next_billing_time),
                access_until,
                team_id: stored.team_id,
            })
            .await
            .map_err(internal)?;
        Ok(decision)
    }

    async fn apply(
        &self,
        user: &MacroUserIdStr<'_>,
        team: Option<&uuid::Uuid>,
        decision: &Decision,
    ) -> Result<(), PayPalBillingError> {
        // A team owner's subscription pays for the team's seats.
        if let Some(team) = team {
            return match decision {
                Decision::Ignore => Ok(()),
                Decision::Grant { started_trial, .. } => {
                    if *started_trial {
                        self.access.mark_trialed(user).await.map_err(internal)?;
                    }
                    self.access.grant_team(team).await.map_err(internal)
                }
                Decision::KeepUntil { .. } => self.access.grant_team(team).await.map_err(internal),
                Decision::Revoke { .. } => self.access.revoke_team(team).await.map_err(internal),
            };
        }
        match decision {
            Decision::Ignore => Ok(()),
            Decision::Grant {
                tier,
                started_trial,
            } => {
                if *started_trial {
                    self.access.mark_trialed(user).await.map_err(internal)?;
                }
                self.access
                    .grant(user, tier.clone())
                    .await
                    .map_err(internal)
            }
            // Still within what was paid for (or the trial): keep the tier.
            Decision::KeepUntil { tier, .. } => self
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
        Ok(rows.into_iter().find(|row| match row.status {
            PayPalStatus::Active | PayPalStatus::Suspended => true,
            PayPalStatus::Cancelled => row.access_until.is_some_and(|until| until > now),
            _ => false,
        }))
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
        self.api.cancel(&row.id).await.map_err(upstream)?;
        self.sync(Some(user), &row.id, now).await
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
        })
    }

    /// Revoke every cancelled subscription whose kept access has ended.
    /// Returns how many were revoked.
    #[tracing::instrument(name = "billing.paypal.end_cancelled", skip_all, fields(ended = tracing::field::Empty), err)]
    pub async fn end_cancelled(&self, now: DateTime<Utc>) -> Result<usize, PayPalBillingError> {
        let rows = self.store.ended(now).await.map_err(internal)?;
        let mut ended = 0;
        for row in rows {
            let Some(terms) = self.plans.terms(&row.plan_id) else {
                continue;
            };
            let Ok(user) = MacroUserIdStr::parse_from_str(&row.user_id) else {
                continue;
            };
            match row.team_id.as_ref() {
                Some(team) => self.access.revoke_team(team).await.map_err(internal)?,
                None => self
                    .access
                    .revoke(&user, RoleStatus::Canceled, terms.plan.product_tier())
                    .await
                    .map_err(internal)?,
            }
            self.store
                .save(&StoredSubscription {
                    access_until: None,
                    ..row
                })
                .await
                .map_err(internal)?;
            ended += 1;
        }
        tracing::Span::current().record("ended", ended);
        Ok(ended)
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
        // A pending subscription bills nothing until the buyer approves it, so
        // a fresh request id per checkout can at worst leave an abandoned one.
        let created = self
            .api
            .create_subscription(&NewSubscription {
                plan_id: plan_id.clone(),
                custom_id: customer.clone(),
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
                team_id,
            })
            .await
            .map_err(internal)?;
        Ok(created.approve_url)
    }
}
