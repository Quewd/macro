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
    signature_valid: bool,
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
        Ok(self.subscriptions.lock().unwrap().get(id).cloned())
    }

    async fn cancel(&self, id: &str) -> Result<(), FakeError> {
        self.cancelled.lock().unwrap().push(id.to_owned());
        if let Some(facts) = self.subscriptions.lock().unwrap().get_mut(id) {
            facts.status = PayPalStatus::Cancelled;
            facts.next_billing_time = None;
        }
        Ok(())
    }

    async fn verify_webhook(&self, _: &WebhookSignature, _: &str) -> Result<bool, FakeError> {
        Ok(self.signature_valid)
    }
}

#[derive(Default)]
struct FakeStore(Mutex<HashMap<String, StoredSubscription>>);

impl PayPalStore for Arc<FakeStore> {
    type Error = FakeError;

    async fn insert(&self, row: &StoredSubscription) -> Result<(), FakeError> {
        self.0.lock().unwrap().insert(row.id.clone(), row.clone());
        Ok(())
    }
    async fn get(&self, id: &str) -> Result<Option<StoredSubscription>, FakeError> {
        Ok(self.0.lock().unwrap().get(id).cloned())
    }
    async fn for_user(&self, user_id: &str) -> Result<Vec<StoredSubscription>, FakeError> {
        Ok(self
            .0
            .lock()
            .unwrap()
            .values()
            .filter(|row| row.user_id == user_id)
            .cloned()
            .collect())
    }
    async fn save(&self, row: &StoredSubscription) -> Result<(), FakeError> {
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
}

#[derive(Debug, Clone, PartialEq)]
enum Effect {
    Grant(String, ProductTier),
    Revoke(String, RoleStatus, ProductTier),
    Trialed(String),
    GrantTeam(uuid::Uuid),
    RevokeTeam(uuid::Uuid),
}

#[derive(Default)]
struct FakeAccess {
    effects: Mutex<Vec<Effect>>,
    trialed: Mutex<Vec<String>>,
}

impl SubscriberAccess for Arc<FakeAccess> {
    type Error = FakeError;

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
    async fn grant_team(&self, team_id: &uuid::Uuid) -> Result<(), FakeError> {
        self.effects
            .lock()
            .unwrap()
            .push(Effect::GrantTeam(*team_id));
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
fn approved(id: &str, custom_id: &str, plan: &str) -> PayPalSubscriptionFacts {
    PayPalSubscriptionFacts {
        id: id.into(),
        plan_id: plan.into(),
        custom_id: Some(custom_id.into()),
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
    assert_eq!(created[0].custom_id, USER);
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
        vec![Effect::Trialed(USER.into()), Effect::GrantTeam(team)]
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
