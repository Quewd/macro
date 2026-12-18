//! The PayPal flow end to end over fakes: the onboarding trial checkout
//! creates a PayPal subscription on the trial plan, and the verified webhook
//! for it makes its buyer Premium. Only the account we created it for gets
//! anything.

use std::collections::HashMap;
use std::num::NonZeroU64;
use std::sync::{Arc, Mutex};

use chrono::{Duration, TimeZone};
use teams::domain::model::SeatPlan;

use super::*;
use crate::service::subscription_checkout::{CheckoutError, CheckoutService};

const USER: &str = "macro|buyer@example.com";
const OTHER: &str = "macro|other@example.com";
const TRIAL_WEBHOOK: &str =
    r#"{"event_type":"BILLING.SUBSCRIPTION.ACTIVATED","resource":{"id":"I-1"}}"#;

#[derive(Debug, thiserror::Error)]
#[error("fake failure")]
struct FakeError;

#[derive(Default)]
struct FakeApi {
    created: Mutex<Vec<NewSubscription>>,
    subscriptions: Mutex<HashMap<String, PayPalSubscriptionFacts>>,
    cancelled: Mutex<Vec<String>>,
    revised: Mutex<Vec<(String, u64)>>,
    /// Subscriptions whose payments were refunded.
    refunded: Mutex<Vec<String>>,
    /// Subscriptions whose cancel fails (PayPal down for them).
    failing_cancel: Mutex<Vec<String>>,
    /// Subscriptions PayPal fails to read (PayPal down for them).
    failing_read: Mutex<Vec<String>>,
    signature_valid: bool,
}

/// The fake payer id (`macro_user` id) of an account.
fn payer(user: &str) -> uuid::Uuid {
    match user {
        USER => uuid::Uuid::from_u128(1),
        OTHER => uuid::Uuid::from_u128(2),
        _ => uuid::Uuid::from_u128(99),
    }
}

impl FakeApi {
    fn set(&self, facts: PayPalSubscriptionFacts) {
        self.subscriptions
            .lock()
            .unwrap()
            .insert(facts.id.clone(), facts);
    }
}

impl PayPalApi for Arc<FakeApi> {
    type Error = FakeError;

    async fn create_subscription(
        &self,
        request: &NewSubscription,
    ) -> Result<CreatedSubscription, FakeError> {
        let mut created = self.created.lock().unwrap();
        created.push(request.clone());
        let id = format!("I-{}", created.len());
        Ok(CreatedSubscription {
            approve_url: format!(
                "https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA-{id}"
            ),
            id,
        })
    }

    async fn subscription(&self, id: &str) -> Result<Option<PayPalSubscriptionFacts>, FakeError> {
        if self.failing_read.lock().unwrap().iter().any(|f| f == id) {
            return Err(FakeError);
        }
        Ok(self.subscriptions.lock().unwrap().get(id).cloned())
    }

    async fn cancel(&self, id: &str) -> Result<(), FakeError> {
        if self.failing_cancel.lock().unwrap().iter().any(|f| f == id) {
            return Err(FakeError);
        }
        self.cancelled.lock().unwrap().push(id.to_owned());
        if let Some(facts) = self.subscriptions.lock().unwrap().get_mut(id) {
            facts.status = PayPalStatus::Cancelled;
            facts.next_billing_time = None;
        }
        Ok(())
    }

    async fn refund_payments(&self, id: &str) -> Result<usize, FakeError> {
        self.refunded.lock().unwrap().push(id.to_owned());
        Ok(1)
    }

    async fn revise_quantity(
        &self,
        id: &str,
        quantity: NonZeroU64,
        _return_url: &str,
        _cancel_url: &str,
    ) -> Result<Option<String>, FakeError> {
        self.revised
            .lock()
            .unwrap()
            .push((id.to_owned(), quantity.get()));
        Ok(Some(format!(
            "https://www.sandbox.paypal.com/webapps/billing/subscriptions/update?ba_token=BA-{id}"
        )))
    }

    async fn verify_webhook(&self, _: &WebhookSignature, _: &str) -> Result<bool, FakeError> {
        Ok(self.signature_valid)
    }
}

/// Rows, an optional stale snapshot that reads return instead (what a
/// concurrent sync read before another one saved), and a log of lock,
/// unlock, read and save calls.
#[derive(Default)]
struct FakeStore(
    Mutex<HashMap<String, StoredSubscription>>,
    Mutex<Option<HashMap<String, StoredSubscription>>>,
    Arc<Mutex<Vec<String>>>,
    /// Accounts whose lock is held now: a second lock for one of them would
    /// deadlock in production, so the fake fails the test instead.
    Arc<Mutex<Vec<String>>>,
    /// Run once when the next lock is taken: what a concurrent sync that
    /// held the lock first had written.
    Mutex<Option<RowsChange>>,
);

type RowsChange = Box<dyn FnOnce(&mut HashMap<String, StoredSubscription>) + Send>;

/// The fake account lock: logs its release.
struct FakeGuard(Arc<Mutex<Vec<String>>>, Arc<Mutex<Vec<String>>>, String);

impl Drop for FakeGuard {
    fn drop(&mut self) {
        self.0.lock().unwrap().push("unlock".into());
        self.1.lock().unwrap().retain(|held| held != &self.2);
    }
}

impl FakeStore {
    fn log(&self, event: &str) {
        self.2.lock().unwrap().push(event.into());
    }
    fn rows(&self) -> HashMap<String, StoredSubscription> {
        match self.1.lock().unwrap().clone() {
            Some(stale) => stale,
            None => self.0.lock().unwrap().clone(),
        }
    }
    /// From now on reads see the rows as they are now.
    fn freeze_reads(&self) {
        *self.1.lock().unwrap() = Some(self.0.lock().unwrap().clone());
    }
}

impl PayPalStore for Arc<FakeStore> {
    type Error = FakeError;

    async fn insert(&self, row: &StoredSubscription) -> Result<(), FakeError> {
        self.0.lock().unwrap().insert(row.id.clone(), row.clone());
        Ok(())
    }
    async fn get(&self, id: &str) -> Result<Option<StoredSubscription>, FakeError> {
        self.log("read");
        Ok(self.rows().get(id).cloned())
    }
    async fn for_user(&self, user_id: &str) -> Result<Vec<StoredSubscription>, FakeError> {
        self.log("read");
        Ok(self
            .rows()
            .values()
            .filter(|row| row.user_id == user_id)
            .cloned()
            .collect())
    }
    async fn for_team(&self, team_id: &uuid::Uuid) -> Result<Vec<StoredSubscription>, FakeError> {
        self.log("read");
        Ok(self
            .rows()
            .values()
            .filter(|row| row.team_id.as_ref() == Some(team_id))
            .cloned()
            .collect())
    }
    async fn unsettled_duplicates(&self) -> Result<Vec<StoredSubscription>, FakeError> {
        let mut rows: Vec<_> = self
            .0
            .lock()
            .unwrap()
            .values()
            .filter(|row| row.duplicate && row.status != PayPalStatus::Cancelled)
            .cloned()
            .collect();
        rows.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(rows)
    }
    async fn orphaned(&self) -> Result<Vec<StoredSubscription>, FakeError> {
        Ok(self
            .0
            .lock()
            .unwrap()
            .values()
            .filter(|row| {
                row.for_team
                    && row.team_id.is_none()
                    && matches!(row.status, PayPalStatus::Active | PayPalStatus::Suspended)
            })
            // In id order, so a test knows which row the sweep meets first.
            .map(|row| (row.id.clone(), row.clone()))
            .collect::<std::collections::BTreeMap<_, _>>()
            .into_values()
            .collect())
    }
    type Guard = FakeGuard;

    async fn lock(&self, user_id: &str) -> Result<FakeGuard, FakeError> {
        {
            let mut held = self.3.lock().unwrap();
            assert!(
                !held.iter().any(|h| h == user_id),
                "{user_id}'s lock taken twice: this deadlocks in production"
            );
            held.push(user_id.to_owned());
        }
        if let Some(change) = self.4.lock().unwrap().take() {
            change(&mut self.0.lock().unwrap());
        }
        // Inside the lock every write before it is visible.
        *self.1.lock().unwrap() = None;
        self.log(&format!("lock {user_id}"));
        Ok(FakeGuard(
            self.2.clone(),
            self.3.clone(),
            user_id.to_owned(),
        ))
    }
    async fn save(&self, row: &StoredSubscription) -> Result<(), FakeError> {
        self.log("save");
        self.0.lock().unwrap().insert(row.id.clone(), row.clone());
        Ok(())
    }
    async fn ended(&self, now: DateTime<Utc>) -> Result<Vec<StoredSubscription>, FakeError> {
        Ok(self
            .0
            .lock()
            .unwrap()
            .values()
            .filter(|row| {
                row.status == PayPalStatus::Cancelled
                    && row.access_until.is_some_and(|until| until <= now)
            })
            .cloned()
            .collect())
    }
    /// Every row awaiting approval counts as stale: the 24-hour cutoff is
    /// the Postgres store's query, tested there.
    async fn stale_pending(
        &self,
        _before: DateTime<Utc>,
    ) -> Result<Vec<StoredSubscription>, FakeError> {
        let mut rows: Vec<_> = self
            .0
            .lock()
            .unwrap()
            .values()
            .filter(|row| row.status == PayPalStatus::ApprovalPending)
            .cloned()
            .collect();
        rows.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(rows)
    }
}

#[derive(Debug, Clone, PartialEq)]
enum Effect {
    Grant(String, ProductTier),
    Revoke(String, RoleStatus, ProductTier),
    Trialed(String),
    GrantTeam(uuid::Uuid, SeatPlan),
    RevokeTeam(uuid::Uuid),
}

#[derive(Default)]
struct FakeAccess {
    effects: Mutex<Vec<Effect>>,
    trialed: Mutex<Vec<String>>,
    stripe: Mutex<SubscriptionHistory>,
    seats: Mutex<u64>,
    store_plan: Mutex<bool>,
}

impl SubscriberAccess for Arc<FakeAccess> {
    type Error = FakeError;

    async fn has_live_store_plan(
        &self,
        _: &MacroUserIdStr<'_>,
        _: DateTime<Utc>,
    ) -> Result<bool, FakeError> {
        Ok(*self.store_plan.lock().unwrap())
    }

    async fn grant(&self, user: &MacroUserIdStr<'_>, tier: ProductTier) -> Result<(), FakeError> {
        self.effects
            .lock()
            .unwrap()
            .push(Effect::Grant(user.as_ref().to_owned(), tier));
        Ok(())
    }
    async fn revoke(
        &self,
        user: &MacroUserIdStr<'_>,
        status: RoleStatus,
        tier: ProductTier,
    ) -> Result<(), FakeError> {
        self.effects
            .lock()
            .unwrap()
            .push(Effect::Revoke(user.as_ref().to_owned(), status, tier));
        Ok(())
    }
    async fn grant_team(&self, team_id: &uuid::Uuid, plan: SeatPlan) -> Result<(), FakeError> {
        self.effects
            .lock()
            .unwrap()
            .push(Effect::GrantTeam(*team_id, plan));
        Ok(())
    }
    async fn revoke_team(&self, team_id: &uuid::Uuid) -> Result<(), FakeError> {
        self.effects
            .lock()
            .unwrap()
            .push(Effect::RevokeTeam(*team_id));
        Ok(())
    }
    async fn mark_trialed(&self, user: &MacroUserIdStr<'_>) -> Result<(), FakeError> {
        self.trialed.lock().unwrap().push(user.as_ref().to_owned());
        self.effects
            .lock()
            .unwrap()
            .push(Effect::Trialed(user.as_ref().to_owned()));
        Ok(())
    }
    async fn has_trialed(&self, user: &MacroUserIdStr<'_>) -> Result<bool, FakeError> {
        Ok(self
            .trialed
            .lock()
            .unwrap()
            .iter()
            .any(|u| u == user.as_ref()))
    }
    async fn payer_id(&self, user: &MacroUserIdStr<'_>) -> Result<Option<uuid::Uuid>, FakeError> {
        Ok(Some(payer(user.as_ref())))
    }
    async fn stripe_history(
        &self,
        _user: &MacroUserIdStr<'_>,
    ) -> Result<SubscriptionHistory, FakeError> {
        Ok(self.stripe.lock().unwrap().clone())
    }
    async fn seat_count(&self, _team_id: &uuid::Uuid) -> Result<u64, FakeError> {
        Ok(*self.seats.lock().unwrap())
    }
}

type Billing = PayPalBilling<Arc<FakeApi>, Arc<FakeStore>, Arc<FakeAccess>>;

struct Harness {
    api: Arc<FakeApi>,
    store: Arc<FakeStore>,
    access: Arc<FakeAccess>,
    billing: Arc<Billing>,
}

fn harness(signature_valid: bool) -> Harness {
    let api = Arc::new(FakeApi {
        signature_valid,
        ..Default::default()
    });
    let store = Arc::new(FakeStore::default());
    let access = Arc::new(FakeAccess::default());
    let billing = Arc::new(PayPalBilling::new(
        api.clone(),
        store.clone(),
        access.clone(),
        PayPalPlans {
            premium_trial: "P-TRIAL".into(),
            premium_monthly: "P-PREMIUM".into(),
            business_monthly: Some("P-BUSINESS".into()),
            max_monthly: Some("P-MAX".into()),
            ..Default::default()
        },
    ));
    Harness {
        api,
        store,
        access,
        billing,
    }
}

fn user(id: &str) -> MacroUserIdStr<'_> {
    MacroUserIdStr::parse_from_str(id).unwrap()
}

fn now() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 9, 12, 0, 0).unwrap()
}

fn checkout(plan: SeatPlan, trial: bool) -> CheckoutRequest<'static> {
    CheckoutRequest {
        user_id: MacroUserIdStr::parse_from_str(USER).unwrap(),
        plan,
        interval: BillingCadence::Month,
        seats: NonZeroU64::MIN,
        onboarding_trial: trial,
        success_url: "https://app.local/app/onboarding?subscriptionSuccess=true&type=premium"
            .into(),
        cancel_url: "https://app.local/app/onboarding?subscriptionCancel=true".into(),
        discount: None,
        metadata: HashMap::new(),
    }
}

/// PayPal's view after the buyer approves the trial subscription.
fn approved(id: &str, buyer: &str, plan: &str) -> PayPalSubscriptionFacts {
    PayPalSubscriptionFacts {
        id: id.into(),
        plan_id: plan.into(),
        custom_id: Some(payer(buyer).to_string()),
        quantity: 1,
        status: PayPalStatus::Active,
        start_time: Some(now()),
        next_billing_time: Some(now() + Duration::days(30)),
    }
}

fn premium() -> ProductTier {
    SeatPlan::Premium.product_tier()
}

/// MUST NOT BREAK: the trial checkout creates a PayPal subscription on the
/// 30-day trial plan for this account, and PayPal's activation webhook makes
/// exactly that account Premium.
#[tokio::test]
async fn trial_checkout_then_webhook_makes_the_buyer_premium() {
    let h = harness(true);
    let checkout_service = CheckoutService::new(h.billing.clone());

    let result = checkout_service
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    assert!(
        result
            .url
            .starts_with("https://www.sandbox.paypal.com/webapps/billing/subscriptions")
    );
    assert_eq!(result.trial_days, Some(30));

    let created = h.api.created.lock().unwrap().clone();
    assert_eq!(created.len(), 1);
    assert_eq!(created[0].plan_id, "P-TRIAL", "the 30-day trial plan");
    assert_eq!(
        created[0].custom_id,
        payer(USER).to_string(),
        "PayPal gets the account's id, never its email"
    );
    assert!(created[0].return_url.contains("subscriptionSuccess=true"));
    assert_eq!(
        h.store.0.lock().unwrap()["I-1"].status,
        PayPalStatus::ApprovalPending
    );
    assert!(
        h.access.effects.lock().unwrap().is_empty(),
        "nothing granted before approval"
    );

    h.api.set(approved("I-1", USER, "P-TRIAL"));
    h.billing
        .webhook(&WebhookSignature::default(), TRIAL_WEBHOOK, now())
        .await
        .unwrap();

    assert_eq!(
        *h.access.effects.lock().unwrap(),
        vec![
            Effect::Trialed(USER.into()),
            Effect::Grant(USER.into(), premium())
        ]
    );
    let stored = h.store.0.lock().unwrap()["I-1"].clone();
    assert_eq!(stored.status, PayPalStatus::Active);
    assert_eq!(stored.next_billing_time, Some(now() + Duration::days(30)));

    let status = h.billing.status(&user(USER), now()).await.unwrap();
    assert_eq!(status.trial_end, Some(now() + Duration::days(30)));
    assert_eq!(status.renewal_date, Some(now() + Duration::days(30)));
    assert_eq!(status.interval, Some(BillingInterval::Month));
}

#[tokio::test]
async fn unsigned_webhook_grants_nothing() {
    let h = harness(false);
    CheckoutService::new(h.billing.clone())
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    let error = h
        .billing
        .webhook(&WebhookSignature::default(), TRIAL_WEBHOOK, now())
        .await
        .unwrap_err();
    assert!(matches!(error, PayPalBillingError::InvalidSignature));
    assert!(h.access.effects.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_subscription_we_did_not_create_grants_nothing() {
    let h = harness(true);
    // Someone subscribed to our plan directly at PayPal and named an account.
    h.api.set(approved("I-9", USER, "P-PREMIUM"));
    let webhook = r#"{"event_type":"BILLING.SUBSCRIPTION.ACTIVATED","resource":{"id":"I-9"}}"#;
    h.billing
        .webhook(&WebhookSignature::default(), webhook, now())
        .await
        .unwrap();
    assert!(h.access.effects.lock().unwrap().is_empty());
}

#[tokio::test]
async fn return_sync_refuses_another_accounts_subscription() {
    let h = harness(true);
    CheckoutService::new(h.billing.clone())
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    let error = h
        .billing
        .sync(Some(&user(OTHER)), "I-1", now())
        .await
        .unwrap_err();
    assert!(matches!(error, PayPalBillingError::Refused(_)));
    assert!(h.access.effects.lock().unwrap().is_empty());

    // The buyer's own return applies it.
    h.billing
        .sync(Some(&user(USER)), "I-1", now())
        .await
        .unwrap();
    assert!(
        h.access
            .effects
            .lock()
            .unwrap()
            .contains(&Effect::Grant(USER.into(), premium()))
    );
}

#[tokio::test]
async fn no_second_trial_and_no_second_subscription() {
    let h = harness(true);
    let checkout_service = CheckoutService::new(h.billing.clone());
    checkout_service
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    h.billing
        .sync(Some(&user(USER)), "I-1", now())
        .await
        .unwrap();

    let again = checkout_service
        .create(checkout(SeatPlan::Premium, false))
        .await;
    assert!(matches!(again, Err(CheckoutError::AlreadySubscribed)));

    let eligibility = checkout_service
        .trial_eligibility(&user(USER))
        .await
        .unwrap();
    assert!(!eligibility.eligible);
    assert!(eligibility.existing_subscription);
}

#[tokio::test]
async fn paid_checkout_uses_the_plan_without_trial() {
    let h = harness(true);
    let result = CheckoutService::new(h.billing.clone())
        .create(checkout(SeatPlan::Business, false))
        .await
        .unwrap();
    assert_eq!(result.trial_days, None);
    assert_eq!(h.api.created.lock().unwrap()[0].plan_id, "P-BUSINESS");
}

#[tokio::test]
async fn a_team_owners_trial_pays_for_every_seat_then_ends_with_the_team() {
    let h = harness(true);
    let team = uuid::Uuid::from_u128(7);
    let mut request = checkout(SeatPlan::Premium, true);
    request.metadata.insert("team_id".into(), team.to_string());
    request.seats = NonZeroU64::new(3).unwrap();
    let result = CheckoutService::new(h.billing.clone())
        .create(request)
        .await
        .unwrap();
    assert_eq!(result.trial_days, Some(30));
    {
        let created = h.api.created.lock().unwrap();
        assert_eq!(created[0].plan_id, "P-TRIAL");
        assert_eq!(created[0].quantity.get(), 3);
    }
    // Approved: the owner's trial is used and the team's seats are stamped,
    // not a personal plan.
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    h.billing.sync(None, "I-1", now()).await.unwrap();
    assert_eq!(
        *h.access.effects.lock().unwrap(),
        vec![
            Effect::Trialed(USER.into()),
            Effect::GrantTeam(team, SeatPlan::Premium)
        ]
    );
    // Expired: the team stops paying.
    let mut expired = approved("I-1", USER, "P-TRIAL");
    expired.status = PayPalStatus::Expired;
    h.api.set(expired);
    h.billing.sync(None, "I-1", now()).await.unwrap();
    assert_eq!(
        h.access.effects.lock().unwrap().last(),
        Some(&Effect::RevokeTeam(team))
    );
}

#[tokio::test]
async fn cancel_keeps_premium_until_the_period_ends_then_revokes() {
    let h = harness(true);
    CheckoutService::new(h.billing.clone())
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    h.billing
        .sync(Some(&user(USER)), "I-1", now())
        .await
        .unwrap();
    h.access.effects.lock().unwrap().clear();

    let end = now() + Duration::days(30);
    let decision = h.billing.cancel(&user(USER), now()).await.unwrap();
    assert_eq!(
        decision,
        Decision::KeepUntil {
            tier: premium(),
            until: end
        }
    );
    assert_eq!(*h.api.cancelled.lock().unwrap(), vec!["I-1".to_owned()]);
    let status = h.billing.status(&user(USER), now()).await.unwrap();
    assert_eq!(status.renewal_date, None);
    assert_eq!(status.cancels_at, Some(end));

    // Before the end: nothing revoked.
    assert_eq!(h.billing.end_cancelled(now()).await.unwrap(), 0);
    assert!(
        !h.access
            .effects
            .lock()
            .unwrap()
            .iter()
            .any(|effect| matches!(effect, Effect::Revoke(..)))
    );
    // After it: revoked once.
    assert_eq!(h.billing.end_cancelled(end).await.unwrap(), 1);
    assert_eq!(h.billing.end_cancelled(end).await.unwrap(), 0);
    assert!(h.access.effects.lock().unwrap().contains(&Effect::Revoke(
        USER.into(),
        RoleStatus::Canceled,
        premium()
    )));
}

#[tokio::test]
async fn suspended_payment_revokes() {
    let h = harness(true);
    CheckoutService::new(h.billing.clone())
        .create(checkout(SeatPlan::Premium, false))
        .await
        .unwrap();
    let mut facts = approved("I-1", USER, "P-PREMIUM");
    facts.status = PayPalStatus::Suspended;
    h.api.set(facts);
    let webhook = r#"{"event_type":"BILLING.SUBSCRIPTION.SUSPENDED","resource":{"id":"I-1"}}"#;
    h.billing
        .webhook(&WebhookSignature::default(), webhook, now())
        .await
        .unwrap();
    assert_eq!(
        *h.access.effects.lock().unwrap(),
        vec![Effect::Revoke(USER.into(), RoleStatus::PastDue, premium())]
    );
}

#[tokio::test]
async fn payment_event_syncs_its_subscription() {
    let h = harness(true);
    CheckoutService::new(h.billing.clone())
        .create(checkout(SeatPlan::Premium, false))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-PREMIUM"));
    let webhook = r#"{"event_type":"PAYMENT.SALE.COMPLETED","resource":{"id":"SALE-1","billing_agreement_id":"I-1"}}"#;
    h.billing
        .webhook(&WebhookSignature::default(), webhook, now())
        .await
        .unwrap();
    assert_eq!(
        *h.access.effects.lock().unwrap(),
        vec![Effect::Grant(USER.into(), premium())]
    );
}

#[tokio::test]
async fn pending_sync_applies_the_callers_approved_checkout_without_its_id() {
    let h = harness(true);
    CheckoutService::new(h.billing.clone())
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    // Not approved yet: nothing.
    let mut pending = approved("I-1", USER, "P-TRIAL");
    pending.status = PayPalStatus::ApprovalPending;
    h.api.set(pending);
    assert!(!h.billing.sync_pending(&user(USER), now()).await.unwrap());
    assert!(h.access.effects.lock().unwrap().is_empty());
    // Another account's pending sync never touches it.
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    assert!(!h.billing.sync_pending(&user(OTHER), now()).await.unwrap());
    assert!(h.access.effects.lock().unwrap().is_empty());
    // Approved: the buyer's sync grants Premium.
    assert!(h.billing.sync_pending(&user(USER), now()).await.unwrap());
    assert!(
        h.access
            .effects
            .lock()
            .unwrap()
            .contains(&Effect::Grant(USER.into(), premium()))
    );
}

/// A team checkout for `seats` seats of `team`.
fn team_checkout(team: uuid::Uuid, seats: u64) -> CheckoutRequest<'static> {
    let mut request = checkout(SeatPlan::Premium, true);
    request.metadata.insert("team_id".into(), team.to_string());
    request.seats = NonZeroU64::new(seats).unwrap();
    request
}

fn revokes(effects: &[Effect]) -> bool {
    effects
        .iter()
        .any(|effect| matches!(effect, Effect::Revoke(..) | Effect::RevokeTeam(_)))
}

/// R1: an old subscription ending (a late or replayed webhook, or the end
/// of its kept access) never strips the plan a newer live one pays for.
#[tokio::test]
async fn an_old_subscriptions_end_keeps_a_newer_live_ones_plan() {
    let h = harness(true);
    let checkout_service = CheckoutService::new(h.billing.clone());
    checkout_service
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    h.billing.sync(None, "I-1", now()).await.unwrap();
    // Cancelled, its period over; then a new paid subscription.
    h.billing.cancel(&user(USER), now()).await.unwrap();
    let end = now() + Duration::days(30);
    // Still within the old period: blocked.
    assert!(
        checkout_service
            .create(checkout(SeatPlan::Premium, false))
            .await
            .is_err()
    );
    h.billing.end_cancelled(end).await.unwrap();
    checkout_service
        .create(checkout(SeatPlan::Premium, false))
        .await
        .unwrap();
    h.api.set(approved("I-2", USER, "P-PREMIUM"));
    h.billing.sync(None, "I-2", end).await.unwrap();
    h.access.effects.lock().unwrap().clear();

    // A replayed EXPIRED for the old one arrives.
    let mut old = approved("I-1", USER, "P-TRIAL");
    old.status = PayPalStatus::Expired;
    h.api.set(old);
    let webhook = r#"{"event_type":"BILLING.SUBSCRIPTION.EXPIRED","resource":{"id":"I-1"}}"#;
    h.billing
        .webhook(&WebhookSignature::default(), webhook, end)
        .await
        .unwrap();
    assert!(
        !revokes(&h.access.effects.lock().unwrap()),
        "the live I-2 still pays for Premium"
    );
}

/// A PayPal subscription ending never strips a plan bought in a phone app.
#[tokio::test]
async fn a_paypal_end_keeps_the_plan_a_phone_app_purchase_pays_for() {
    let h = harness(true);
    let checkout_service = CheckoutService::new(h.billing.clone());
    checkout_service
        .create(checkout(SeatPlan::Premium, false))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-PREMIUM"));
    h.billing.sync(None, "I-1", now()).await.unwrap();
    h.access.effects.lock().unwrap().clear();
    *h.access.store_plan.lock().unwrap() = true;
    let mut ended = approved("I-1", USER, "P-PREMIUM");
    ended.status = PayPalStatus::Expired;
    h.api.set(ended);
    let webhook = r#"{"event_type":"BILLING.SUBSCRIPTION.EXPIRED","resource":{"id":"I-1"}}"#;
    h.billing
        .webhook(&WebhookSignature::default(), webhook, now())
        .await
        .unwrap();
    assert!(
        !revokes(&h.access.effects.lock().unwrap()),
        "the store plan still pays for Premium"
    );
}

/// R1, teams: a second team subscription's end never strips the seats
/// another live one pays for.
#[tokio::test]
async fn an_old_team_subscriptions_end_keeps_the_seats_a_live_one_pays_for() {
    let h = harness(true);
    let team = uuid::Uuid::from_u128(7);
    // Two rows for the team: I-1 active, I-2 cancelled with access ended.
    for id in ["I-1", "I-2"] {
        h.store
            .insert(&StoredSubscription {
                id: id.into(),
                user_id: USER.into(),
                plan_id: "P-PREMIUM".into(),
                status: PayPalStatus::Active,
                next_billing_time: Some(now()),
                access_until: None,
                payer: payer(USER),
                for_team: true,
                team_id: Some(team),
                quantity: 2,
                duplicate: false,
            })
            .await
            .unwrap();
    }
    let mut ended = approved("I-2", USER, "P-PREMIUM");
    ended.status = PayPalStatus::Cancelled;
    ended.next_billing_time = None;
    h.api.set(ended);
    h.store
        .0
        .lock()
        .unwrap()
        .get_mut("I-2")
        .unwrap()
        .access_until = Some(now());
    h.billing.sync(None, "I-2", now()).await.unwrap();
    h.billing.end_cancelled(now()).await.unwrap();
    assert!(!revokes(&h.access.effects.lock().unwrap()));
}

/// R2: two checkouts approved in two tabs: the second is cancelled at
/// PayPal, never a second trial or a second charge.
#[tokio::test]
async fn a_second_approved_checkout_is_cancelled_not_granted() {
    let h = harness(true);
    let checkout_service = CheckoutService::new(h.billing.clone());
    checkout_service
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    checkout_service
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    h.api.set(approved("I-2", USER, "P-TRIAL"));
    h.billing.sync(None, "I-1", now()).await.unwrap();
    let second = h.billing.sync(None, "I-2", now()).await;
    assert!(matches!(
        second,
        Err(PayPalBillingError::Refused(Refusal::Duplicate(_)))
    ));
    assert_eq!(*h.api.cancelled.lock().unwrap(), vec!["I-2".to_owned()]);
    assert_eq!(
        h.access
            .effects
            .lock()
            .unwrap()
            .iter()
            .filter(|effect| matches!(effect, Effect::Trialed(_)))
            .count(),
        1,
        "one trial"
    );
    assert_eq!(
        h.store.0.lock().unwrap()["I-2"].status,
        PayPalStatus::Cancelled
    );
}

/// R2: a trial approved after the account already used its trial (the
/// first was cancelled) is cancelled, not granted.
#[tokio::test]
async fn a_second_trial_is_cancelled_even_after_the_first_ended() {
    let h = harness(true);
    let checkout_service = CheckoutService::new(h.billing.clone());
    checkout_service
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    checkout_service
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    h.billing.sync(None, "I-1", now()).await.unwrap();
    h.billing.cancel(&user(USER), now()).await.unwrap();
    let end = now() + Duration::days(31);
    h.billing.end_cancelled(end).await.unwrap();
    h.api.set(approved("I-2", USER, "P-TRIAL"));
    assert!(h.billing.sync(None, "I-2", end).await.is_err());
    assert!(h.api.cancelled.lock().unwrap().contains(&"I-2".to_owned()));
}

/// R10: PayPal's ACTIVATED webhook and the buyer's return both sync the same
/// new trial at once. The one that loses the race must not take the other's
/// "trial used" mark for a second trial and cancel the buyer's subscription.
#[tokio::test]
async fn the_webhook_and_the_return_racing_on_one_trial_keep_it() {
    let h = harness(true);
    CheckoutService::new(h.billing.clone())
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    // The return read the row (still pending) before the webhook saved it.
    h.store.freeze_reads();
    h.billing.sync(None, "I-1", now()).await.unwrap();
    let late = h.billing.sync(Some(&user(USER)), "I-1", now()).await;
    assert!(late.is_ok(), "{late:?}");
    assert!(
        h.api.cancelled.lock().unwrap().is_empty(),
        "the trial stays"
    );
    assert_eq!(
        h.store.0.lock().unwrap()["I-1"].status,
        PayPalStatus::Active
    );
}

/// R10: two paid checkouts approved at the same moment (two tabs, two
/// webhooks): each sync read the other as still pending. Only one may
/// charge.
#[tokio::test]
async fn two_paid_checkouts_approved_at_once_charge_once() {
    let h = harness(true);
    let checkout_service = CheckoutService::new(h.billing.clone());
    for _ in 0..2 {
        checkout_service
            .create(checkout(SeatPlan::Premium, false))
            .await
            .unwrap();
    }
    h.api.set(approved("I-1", USER, "P-PREMIUM"));
    h.api.set(approved("I-2", USER, "P-PREMIUM"));
    h.store.freeze_reads();
    h.billing.sync(None, "I-1", now()).await.unwrap();
    let second = h.billing.sync(None, "I-2", now()).await;
    assert!(
        matches!(
            second,
            Err(PayPalBillingError::Refused(Refusal::Duplicate(_)))
        ),
        "{second:?}"
    );
    assert_eq!(*h.api.cancelled.lock().unwrap(), vec!["I-2".to_owned()]);
}

/// R6: a deleted team's subscription stops charging, and never takes the
/// owner's own plan away.
#[tokio::test]
async fn a_deleted_teams_subscription_is_cancelled_without_touching_the_owner() {
    let h = harness(true);
    let team = uuid::Uuid::from_u128(7);
    CheckoutService::new(h.billing.clone())
        .create(team_checkout(team, 3))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    h.billing.sync(None, "I-1", now()).await.unwrap();
    h.access.effects.lock().unwrap().clear();

    // The team is deleted: the database sets team_id to NULL.
    h.store.0.lock().unwrap().get_mut("I-1").unwrap().team_id = None;
    assert_eq!(h.billing.end_orphaned().await.unwrap(), 1);
    assert_eq!(*h.api.cancelled.lock().unwrap(), vec!["I-1".to_owned()]);
    assert_eq!(
        h.store.0.lock().unwrap()["I-1"].status,
        PayPalStatus::Cancelled
    );
    // A webhook for it (or the end sweep) changes nobody's roles.
    let mut cancelled = approved("I-1", USER, "P-TRIAL");
    cancelled.status = PayPalStatus::Cancelled;
    h.api.set(cancelled);
    h.billing.sync(None, "I-1", now()).await.unwrap();
    h.billing
        .end_cancelled(now() + Duration::days(60))
        .await
        .unwrap();
    assert!(h.access.effects.lock().unwrap().is_empty());
}

/// R6: a team checkout approved after its team was deleted is cancelled.
#[tokio::test]
async fn a_checkout_for_a_deleted_team_is_cancelled_on_approval() {
    let h = harness(true);
    let team = uuid::Uuid::from_u128(7);
    CheckoutService::new(h.billing.clone())
        .create(team_checkout(team, 2))
        .await
        .unwrap();
    h.store.0.lock().unwrap().get_mut("I-1").unwrap().team_id = None;
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    assert_eq!(
        h.billing.sync(None, "I-1", now()).await.unwrap(),
        Decision::Ignore
    );
    assert_eq!(*h.api.cancelled.lock().unwrap(), vec!["I-1".to_owned()]);
    assert!(h.access.effects.lock().unwrap().is_empty());
}

/// R9: PayPal's custom_id is the payer's id; a subscription echoing the
/// email (or anything else) grants nothing.
#[tokio::test]
async fn a_subscription_naming_the_email_grants_nothing() {
    let h = harness(true);
    CheckoutService::new(h.billing.clone())
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    let mut facts = approved("I-1", USER, "P-TRIAL");
    facts.custom_id = Some(USER.into());
    h.api.set(facts);
    assert!(h.billing.sync(None, "I-1", now()).await.is_err());
    assert!(h.access.effects.lock().unwrap().is_empty());
}

/// R4: a past Stripe subscription rules out the PayPal trial; a live one
/// blocks a PayPal checkout.
#[tokio::test]
async fn stripe_history_counts_for_trial_and_existing_subscription() {
    let h = harness(true);
    let checkout_service = CheckoutService::new(h.billing.clone());
    h.access.stripe.lock().unwrap().has_previous_subscription = true;
    assert!(
        !checkout_service
            .trial_eligibility(&user(USER))
            .await
            .unwrap()
            .eligible
    );
    h.access.stripe.lock().unwrap().has_existing_subscription = true;
    assert!(matches!(
        checkout_service
            .create(checkout(SeatPlan::Premium, false))
            .await,
        Err(CheckoutError::AlreadySubscribed)
    ));
}

/// Seats: when the team grows, the owner is sent to approve the new count
/// at PayPal; an unchanged team changes nothing.
#[tokio::test]
async fn seat_changes_ask_paypal_for_the_new_quantity() {
    let h = harness(true);
    let team = uuid::Uuid::from_u128(7);
    CheckoutService::new(h.billing.clone())
        .create(team_checkout(team, 2))
        .await
        .unwrap();
    let mut facts = approved("I-1", USER, "P-TRIAL");
    facts.quantity = 2;
    h.api.set(facts);
    h.billing.sync(None, "I-1", now()).await.unwrap();

    *h.access.seats.lock().unwrap() = 2;
    let same = h
        .billing
        .sync_seats(
            &user(USER),
            "https://app.local/b",
            "https://app.local/b",
            now(),
        )
        .await
        .unwrap();
    assert_eq!(same.approve_url, None);
    assert!(h.api.revised.lock().unwrap().is_empty());

    *h.access.seats.lock().unwrap() = 3;
    let status = h.billing.status(&user(USER), now()).await.unwrap();
    assert_eq!((status.billed_seats, status.team_seats), (Some(2), Some(3)));
    let grown = h
        .billing
        .sync_seats(
            &user(USER),
            "https://app.local/b",
            "https://app.local/b",
            now(),
        )
        .await
        .unwrap();
    assert_eq!((grown.billed, grown.members), (2, 3));
    assert!(grown.approve_url.is_some());
    assert_eq!(*h.api.revised.lock().unwrap(), vec![("I-1".to_owned(), 3)]);
    // Only the buyer can change it.
    assert!(
        h.billing
            .sync_seats(
                &user(OTHER),
                "https://app.local/b",
                "https://app.local/b",
                now()
            )
            .await
            .is_err()
    );
}

/// R11: a second paid checkout charges its first month when it activates.
/// It is cancelled and that payment refunded; so is one PayPal takes after
/// the cancel (its PAYMENT.SALE webhook arrives later).
#[tokio::test]
async fn a_duplicate_paid_activation_is_refunded_even_when_paid_late() {
    let h = harness(true);
    let checkout_service = CheckoutService::new(h.billing.clone());
    for _ in 0..2 {
        checkout_service
            .create(checkout(SeatPlan::Premium, false))
            .await
            .unwrap();
    }
    h.api.set(approved("I-1", USER, "P-PREMIUM"));
    h.api.set(approved("I-2", USER, "P-PREMIUM"));
    h.billing.sync(None, "I-1", now()).await.unwrap();
    assert!(h.billing.sync(None, "I-2", now()).await.is_err());
    assert_eq!(*h.api.refunded.lock().unwrap(), vec!["I-2".to_owned()]);
    assert!(h.store.0.lock().unwrap()["I-2"].duplicate);
    assert!(!h.api.refunded.lock().unwrap().contains(&"I-1".to_owned()));

    // A payment for I-2 completes after the cancel.
    let webhook =
        r#"{"event_type":"PAYMENT.SALE.COMPLETED","resource":{"billing_agreement_id":"I-2"}}"#;
    let _ = h
        .billing
        .webhook(&WebhookSignature::default(), webhook, now())
        .await;
    assert_eq!(h.api.refunded.lock().unwrap().len(), 2, "refunded again");
    let effects = h.access.effects.lock().unwrap();
    assert_eq!(
        effects
            .iter()
            .filter(|effect| matches!(effect, Effect::Grant(..)))
            .count(),
        1,
        "only I-1 grants"
    );
}

/// R12: every read and write a sync decides on happens while it holds the
/// account's lock, so a late end of an old subscription and the start of a
/// new one (or the webhook and the buyer's return) never interleave.
#[tokio::test]
async fn a_sync_reads_and_saves_only_inside_the_accounts_lock() {
    let h = harness(true);
    CheckoutService::new(h.billing.clone())
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    h.store.2.lock().unwrap().clear();
    h.billing.sync(None, "I-1", now()).await.unwrap();
    h.billing.cancel(&user(USER), now()).await.unwrap();
    h.billing
        .end_cancelled(now() + Duration::days(31))
        .await
        .unwrap();
    let log = h.store.2.lock().unwrap().clone();
    let mut locked = false;
    let mut unlocked_reads = 0;
    for event in &log {
        match event.as_str() {
            "unlock" => locked = false,
            event if event.starts_with("lock") => {
                assert!(!locked, "nested lock would deadlock: {log:?}");
                locked = true;
            }
            "save" => assert!(locked, "a save outside the lock: {log:?}"),
            _ => unlocked_reads += usize::from(!locked),
        }
    }
    // Outside the lock only the lookups that find which account to lock.
    assert!(unlocked_reads <= 4, "{log:?}");
    assert!(log.iter().any(|event| event == "save"));
}

/// R13: one row PayPal keeps failing on never stops the sweeps for the rest.
#[tokio::test]
async fn sweeps_skip_a_failing_row_and_end_the_others() {
    let h = harness(true);
    let team = uuid::Uuid::from_u128(7);
    for id in ["I-1", "I-2"] {
        h.store
            .insert(&StoredSubscription {
                id: id.into(),
                user_id: USER.into(),
                plan_id: "P-PREMIUM".into(),
                status: PayPalStatus::Active,
                next_billing_time: Some(now()),
                access_until: None,
                payer: payer(USER),
                for_team: true,
                team_id: Some(team),
                quantity: 2,
                duplicate: false,
            })
            .await
            .unwrap();
        h.store.0.lock().unwrap().get_mut(id).unwrap().team_id = None;
    }
    h.api.failing_cancel.lock().unwrap().push("I-1".into());
    assert_eq!(h.billing.end_orphaned().await.unwrap(), 1);
    assert_eq!(*h.api.cancelled.lock().unwrap(), vec!["I-2".to_owned()]);
    assert_eq!(
        h.store.0.lock().unwrap()["I-1"].status,
        PayPalStatus::Active,
        "retried next round"
    );
}

/// R3/A3: deleting a team cancels that owner's PayPal subscription for it
/// at once, and nobody else's.
#[tokio::test]
async fn a_deleting_owners_team_subscription_is_cancelled_at_once() {
    let h = harness(true);
    let team = uuid::Uuid::from_u128(7);
    CheckoutService::new(h.billing.clone())
        .create(team_checkout(team, 3))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    h.billing.sync(None, "I-1", now()).await.unwrap();
    h.store.0.lock().unwrap().get_mut("I-1").unwrap().team_id = None;
    assert_eq!(h.billing.end_orphaned().await.unwrap(), 1);
    assert_eq!(*h.api.cancelled.lock().unwrap(), vec!["I-1".to_owned()]);
}

/// R16: a row PayPal would not confirm as the caller's (an old custom_id)
/// is never cancelled at PayPal from Billing.
#[tokio::test]
async fn cancel_checks_ownership_before_cancelling_at_paypal() {
    let h = harness(true);
    CheckoutService::new(h.billing.clone())
        .create(checkout(SeatPlan::Premium, true))
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-TRIAL"));
    h.billing.sync(None, "I-1", now()).await.unwrap();
    let mut legacy = approved("I-1", USER, "P-TRIAL");
    legacy.custom_id = Some(USER.into());
    h.api.set(legacy);
    assert!(h.billing.cancel(&user(USER), now()).await.is_err());
    assert!(h.api.cancelled.lock().unwrap().is_empty());
}

/// R17 (second review 1): the duplicate mark is saved before anything is
/// cancelled, so a request cut off after PayPal's cancel (the buyer closed
/// the tab) still gets its payment refunded by the duplicates sweep.
#[tokio::test]
async fn a_duplicate_cut_off_mid_way_is_still_refunded() {
    let h = harness(true);
    let checkout_service = CheckoutService::new(h.billing.clone());
    for _ in 0..2 {
        checkout_service
            .create(checkout(SeatPlan::Premium, false))
            .await
            .unwrap();
    }
    h.api.set(approved("I-1", USER, "P-PREMIUM"));
    h.api.set(approved("I-2", USER, "P-PREMIUM"));
    h.billing.sync(None, "I-1", now()).await.unwrap();
    // PayPal fails I-2's cancel: the request ends there.
    h.api.failing_cancel.lock().unwrap().push("I-2".into());
    assert!(h.billing.sync(None, "I-2", now()).await.is_err());
    assert!(
        h.store.0.lock().unwrap()["I-2"].duplicate,
        "marked before the cancel"
    );
    assert!(h.api.refunded.lock().unwrap().is_empty());
    // PayPal is back: the sweep cancels and refunds it.
    h.api.failing_cancel.lock().unwrap().clear();
    assert_eq!(h.billing.end_duplicates().await.unwrap(), 1);
    assert_eq!(*h.api.cancelled.lock().unwrap(), vec!["I-2".to_owned()]);
    assert_eq!(*h.api.refunded.lock().unwrap(), vec!["I-2".to_owned()]);
    assert_eq!(
        h.store.0.lock().unwrap()["I-2"].status,
        PayPalStatus::Cancelled
    );
    // Settled: the next round does nothing.
    assert_eq!(h.billing.end_duplicates().await.unwrap(), 0);
}

/// R18 (second review 4): the orphan sweep saves from the row as it is
/// inside the lock, never from its earlier listing: a duplicate mark (and
/// its refunds) written meanwhile survives.
#[tokio::test]
async fn the_orphan_sweep_never_overwrites_a_newer_row() {
    let h = harness(true);
    h.store
        .insert(&StoredSubscription {
            id: "I-1".into(),
            user_id: USER.into(),
            plan_id: "P-PREMIUM".into(),
            status: PayPalStatus::Active,
            next_billing_time: Some(now()),
            access_until: None,
            payer: payer(USER),
            for_team: true,
            team_id: None,
            quantity: 2,
            duplicate: false,
        })
        .await
        .unwrap();
    *h.store.4.lock().unwrap() = Some(Box::new(|rows| {
        rows.get_mut("I-1").unwrap().duplicate = true;
    }));
    h.billing.end_orphaned().await.unwrap();
    assert!(h.store.0.lock().unwrap()["I-1"].duplicate);
}

/// R19 (second review 7): seat syncs run under the account's lock.
#[tokio::test]
async fn seat_sync_runs_inside_the_accounts_lock() {
    let h = harness(true);
    let team = uuid::Uuid::from_u128(7);
    CheckoutService::new(h.billing.clone())
        .create(team_checkout(team, 2))
        .await
        .unwrap();
    let mut facts = approved("I-1", USER, "P-TRIAL");
    facts.quantity = 2;
    h.api.set(facts);
    h.billing.sync(None, "I-1", now()).await.unwrap();
    *h.access.seats.lock().unwrap() = 3;
    h.store.2.lock().unwrap().clear();
    h.billing
        .sync_seats(
            &user(USER),
            "https://app.local/b",
            "https://app.local/b",
            now(),
        )
        .await
        .unwrap();
    let log = h.store.2.lock().unwrap().clone();
    assert!(
        log.first().is_some_and(|e| e.starts_with("lock")),
        "{log:?}"
    );
}

/// A team bought on Max bills its seats at Max: the seats are stamped with
/// the plan bought, not left on Premium.
#[tokio::test]
async fn a_team_bought_on_max_gets_max_seats() {
    let h = harness(true);
    let team = uuid::Uuid::from_u128(7);
    let mut request = checkout(SeatPlan::Max, false);
    request.metadata.insert("team_id".into(), team.to_string());
    CheckoutService::new(h.billing.clone())
        .create(request)
        .await
        .unwrap();
    h.api.set(approved("I-1", USER, "P-MAX"));
    h.billing.sync(None, "I-1", now()).await.unwrap();
    assert_eq!(
        *h.access.effects.lock().unwrap(),
        vec![Effect::GrantTeam(team, SeatPlan::Max)]
    );
}

/// A2: a checkout left awaiting approval past a day expires; one PayPal says
/// the buyer approved after all is granted, not expired; one PayPal fails to
/// read is left for the next round.
#[tokio::test]
async fn abandoned_checkouts_expire_and_an_approved_one_is_granted() {
    let h = harness(true);
    for _ in 0..4 {
        CheckoutService::new(h.billing.clone())
            .create(checkout(SeatPlan::Premium, true))
            .await
            .unwrap();
    }
    // I-1: still pending at PayPal. I-2: unknown to PayPal. I-3: approved
    // but its return never synced. I-4: PayPal fails to read it.
    let mut pending = approved("I-1", USER, "P-TRIAL");
    pending.status = PayPalStatus::ApprovalPending;
    h.api.set(pending);
    h.api.set(approved("I-3", USER, "P-TRIAL"));
    h.api.failing_read.lock().unwrap().push("I-4".into());

    assert_eq!(h.billing.expire_pending(now()).await.unwrap(), 2);

    let rows = h.store.0.lock().unwrap().clone();
    assert_eq!(rows["I-1"].status, PayPalStatus::Expired);
    assert_eq!(rows["I-2"].status, PayPalStatus::Expired);
    assert_eq!(rows["I-3"].status, PayPalStatus::Active);
    assert_eq!(
        rows["I-4"].status,
        PayPalStatus::ApprovalPending,
        "retried next round"
    );
    assert!(
        h.access
            .effects
            .lock()
            .unwrap()
            .contains(&Effect::Grant(USER.into(), premium()))
    );
    // Expired checkouts are no longer synced as pending.
    h.api.failing_read.lock().unwrap().clear();
    let mut pending = approved("I-4", USER, "P-TRIAL");
    pending.status = PayPalStatus::ApprovalPending;
    h.api.set(pending);
    assert_eq!(h.billing.expire_pending(now()).await.unwrap(), 1);
    assert_eq!(h.billing.expire_pending(now()).await.unwrap(), 0);
}
