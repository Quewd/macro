use std::sync::Mutex;

use chrono::{Duration, TimeZone};

use super::*;
use crate::service::subscription_status::billing::BillingInterval;

const USER: &str = "macro|buyer@example.com";
const OTHER: &str = "macro|other@example.com";
const PAYER: &str = "0193a3f0-0000-7000-8000-000000000001";
const OTHER_PAYER: &str = "0193a3f0-0000-7000-8000-000000000002";

fn now() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 18, 12, 0, 0).unwrap()
}

#[derive(Default)]
struct World {
    rows: Vec<StoredPurchase>,
    notifications: Vec<String>,
    granted: Vec<(String, ProductTier)>,
    revoked: Vec<(String, ProductTier)>,
    trialed: Vec<String>,
    ledger: Vec<(Uuid, i64)>,
    other: OtherPlans,
    fail_grant: bool,
    free_plan: bool,
    finished: Vec<String>,
}

#[derive(Default)]
struct Fake(Mutex<World>);

impl StorePurchases for &Fake {
    type Lock = ();

    async fn lock_lineage(&self, _: Platform, _: &str) -> Result<(), PortError> {
        Ok(())
    }

    async fn finish_notification(&self, _: Platform, id: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().finished.push(id.to_owned());
        Ok(())
    }
    async fn get(
        &self,
        platform: Platform,
        store_ref: &str,
    ) -> Result<Option<StoredPurchase>, PortError> {
        let world = self.0.lock().unwrap();
        Ok(world
            .rows
            .iter()
            .find(|row| row.platform == platform && row.store_ref == store_ref)
            .cloned())
    }

    async fn insert(&self, row: &NewPurchase) -> Result<bool, PortError> {
        let mut world = self.0.lock().unwrap();
        if world
            .rows
            .iter()
            .any(|r| r.platform == row.platform && r.store_ref == row.store_ref)
        {
            return Ok(false);
        }
        let payer = if row.user_id == USER {
            PAYER
        } else {
            OTHER_PAYER
        };
        world.rows.push(StoredPurchase {
            id: row.id,
            platform: row.platform,
            store_ref: row.store_ref.clone(),
            user_id: row.user_id.clone(),
            payer: payer.parse().unwrap(),
            product_id: row.product_id.clone(),
            state: row.state,
            expires_at: row.expires_at,
            last_event_at: row.event_at,
            credits_granted: false,
            credits_reversed: false,
            trial: row.trial,
        });
        Ok(true)
    }

    async fn update(&self, update: &PurchaseUpdate) -> Result<(), PortError> {
        let mut world = self.0.lock().unwrap();
        let row = world.rows.iter_mut().find(|r| r.id == update.id).unwrap();
        row.product_id = update.product_id.clone();
        row.state = update.state;
        row.expires_at = update.expires_at;
        row.last_event_at = update.event_at;
        row.trial = update.trial;
        row.credits_granted = update.credits_granted;
        row.credits_reversed = update.credits_reversed;
        Ok(())
    }

    async fn begin_notification(&self, _: Platform, id: &str) -> Result<bool, PortError> {
        let mut world = self.0.lock().unwrap();
        if world.notifications.iter().any(|n| n == id) {
            return Ok(false);
        }
        world.notifications.push(id.into());
        Ok(true)
    }

    async fn live_plan(
        &self,
        user_id: &str,
        now: DateTime<Utc>,
    ) -> Result<Option<StoredPurchase>, PortError> {
        let world = self.0.lock().unwrap();
        Ok(world
            .rows
            .iter()
            .find(|r| {
                r.user_id == user_id
                    && matches!(r.state, StoreState::Active | StoreState::Grace)
                    && r.expires_at.is_none_or(|until| until > now)
            })
            .cloned())
    }

    async fn forget_notification(&self, _: Platform, id: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().notifications.retain(|n| n != id);
        Ok(())
    }

    async fn lapsed(&self, now: DateTime<Utc>) -> Result<Vec<StoredPurchase>, PortError> {
        let world = self.0.lock().unwrap();
        Ok(world
            .rows
            .iter()
            .filter(|r| matches!(r.state, StoreState::Active | StoreState::Grace))
            .filter(|r| r.expires_at.is_some_and(|until| until <= now))
            .cloned()
            .collect())
    }
}

impl StoreEntitlements for &Fake {
    async fn can_hold_credits(&self, _: &MacroUserIdStr<'_>) -> Result<bool, PortError> {
        Ok(!self.0.lock().unwrap().free_plan)
    }
    async fn payer_id(&self, user: &MacroUserIdStr<'_>) -> Result<Option<Uuid>, PortError> {
        Ok(match user.as_ref() {
            USER => Some(PAYER.parse().unwrap()),
            OTHER => Some(OTHER_PAYER.parse().unwrap()),
            _ => None,
        })
    }

    async fn user_for_payer(&self, payer: Uuid) -> Result<Option<String>, PortError> {
        Ok(match payer.to_string().as_str() {
            PAYER => Some(USER.into()),
            OTHER_PAYER => Some(OTHER.into()),
            _ => None,
        })
    }

    async fn grant(&self, user: &MacroUserIdStr<'_>, tier: ProductTier) -> Result<(), PortError> {
        if std::mem::take(&mut self.0.lock().unwrap().fail_grant) {
            return Err(PortError::new(anyhow::anyhow!("roles down")));
        }
        self.0
            .lock()
            .unwrap()
            .granted
            .push((user.as_ref().into(), tier));
        Ok(())
    }

    async fn revoke(
        &self,
        user: &MacroUserIdStr<'_>,
        _: RoleStatus,
        tier: ProductTier,
    ) -> Result<(), PortError> {
        self.0
            .lock()
            .unwrap()
            .revoked
            .push((user.as_ref().into(), tier));
        Ok(())
    }

    async fn has_trialed(&self, user: &MacroUserIdStr<'_>) -> Result<bool, PortError> {
        Ok(self
            .0
            .lock()
            .unwrap()
            .trialed
            .iter()
            .any(|u| u == user.as_ref()))
    }

    async fn mark_trialed(&self, user: &MacroUserIdStr<'_>) -> Result<(), PortError> {
        self.0.lock().unwrap().trialed.push(user.as_ref().into());
        Ok(())
    }

    async fn other_live_plans(
        &self,
        _: &MacroUserIdStr<'_>,
        _: Platform,
        _: &str,
        _: DateTime<Utc>,
    ) -> Result<OtherPlans, PortError> {
        Ok(self.0.lock().unwrap().other.clone())
    }

    async fn grant_credits(
        &self,
        _: &MacroUserIdStr<'_>,
        id: Uuid,
        cents: u32,
        _: &str,
    ) -> Result<bool, PortError> {
        let mut world = self.0.lock().unwrap();
        if world.ledger.iter().any(|(existing, _)| *existing == id) {
            return Ok(false);
        }
        world.ledger.push((id, i64::from(cents)));
        Ok(true)
    }

    async fn reverse_credits(
        &self,
        granted: Uuid,
        id: Uuid,
        cents: u32,
        _: &str,
    ) -> Result<bool, PortError> {
        let mut world = self.0.lock().unwrap();
        if !world
            .ledger
            .iter()
            .any(|(existing, _)| *existing == granted)
            || world.ledger.iter().any(|(existing, _)| *existing == id)
        {
            return Ok(false);
        }
        world.ledger.push((id, -i64::from(cents)));
        Ok(true)
    }
}

fn products() -> StoreProducts {
    StoreProducts::from_json(
        r#"[
            {"id":"p.premium","kind":"plan","tier":"premium"},
            {"id":"p.max","kind":"plan","tier":"max"},
            {"id":"p.credits.1000","kind":"credits","cents":1000}
        ]"#,
    )
    .unwrap()
}

fn service(fake: &Fake) -> StoreBilling<&Fake, &Fake> {
    StoreBilling::new(fake, fake, products(), true, vec!["*".to_owned()])
}

fn facts(product: &str, state: StoreState, token: &str) -> PurchaseFacts {
    PurchaseFacts {
        platform: Platform::Apple,
        store_ref: "1000".into(),
        transaction_id: "1001".into(),
        product_id: product.into(),
        account_token: Some(token.into()),
        environment: Environment::Production,
        state,
        trial: false,
        expires_at: Some(now() + Duration::days(30)),
        event_at: now(),
    }
}

fn user(id: &str) -> MacroUserIdStr<'_> {
    MacroUserIdStr::parse_from_str(id).unwrap()
}

fn balance(fake: &Fake) -> i64 {
    fake.0
        .lock()
        .unwrap()
        .ledger
        .iter()
        .map(|(_, cents)| cents)
        .sum()
}

/// The one thing that must not break: a purchase never grants the wrong
/// account, never twice, and never survives a refund.
#[tokio::test]
async fn a_purchase_for_another_account_grants_nothing() {
    let fake = Fake::default();
    let service = service(&fake);
    // The caller sends a transaction whose token is somebody else's.
    let result = service
        .apply_for_caller(
            &user(USER),
            &facts("p.premium", StoreState::Active, OTHER_PAYER),
            now(),
        )
        .await;
    assert!(matches!(
        result,
        Err(StoreBillingError::Refused(Refusal::WrongOwner(_)))
    ));
    // And one with no token at all.
    let mut bare = facts("p.premium", StoreState::Active, PAYER);
    bare.account_token = None;
    assert!(
        service
            .apply_for_caller(&user(USER), &bare, now())
            .await
            .is_err()
    );
    let world = fake.0.lock().unwrap();
    assert!(world.granted.is_empty());
    assert!(world.rows.is_empty());
}

#[tokio::test]
async fn a_second_account_cannot_take_over_a_linked_purchase() {
    let fake = Fake::default();
    let service = service(&fake);
    service
        .apply_for_caller(
            &user(USER),
            &facts("p.premium", StoreState::Active, PAYER),
            now(),
        )
        .await
        .unwrap();
    // The same lineage replayed under the other account's own token.
    let result = service
        .apply_for_caller(
            &user(OTHER),
            &facts("p.premium", StoreState::Active, OTHER_PAYER),
            now(),
        )
        .await;
    assert!(matches!(
        result,
        Err(StoreBillingError::Refused(Refusal::AlreadyLinked(_)))
    ));
    assert_eq!(
        fake.0.lock().unwrap().granted,
        vec![(USER.to_owned(), ProductTier::Opus)]
    );
}

#[tokio::test]
async fn applying_the_same_purchase_twice_changes_nothing_more() {
    let fake = Fake::default();
    let service = service(&fake);
    let pack = facts("p.credits.1000", StoreState::Active, PAYER);
    for _ in 0..3 {
        service
            .apply_for_caller(&user(USER), &pack, now())
            .await
            .unwrap();
    }
    assert_eq!(balance(&fake), 1000);
    let plan = PurchaseFacts {
        store_ref: "2000".into(),
        transaction_id: "2001".into(),
        ..facts("p.premium", StoreState::Active, PAYER)
    };
    service
        .apply_for_caller(&user(USER), &plan, now())
        .await
        .unwrap();
    service
        .apply_for_caller(&user(USER), &plan, now())
        .await
        .unwrap();
    // Granting a role twice is harmless; the trial marker is the only flag.
    assert!(fake.0.lock().unwrap().trialed.is_empty());
}

#[tokio::test]
async fn a_refund_removes_the_plan_and_the_pack_credits_once() {
    let fake = Fake::default();
    let service = service(&fake);
    let plan = facts("p.max", StoreState::Active, PAYER);
    service
        .apply_for_caller(&user(USER), &plan, now())
        .await
        .unwrap();
    let refund = PurchaseFacts {
        state: StoreState::Refunded,
        event_at: now() + Duration::hours(1),
        ..plan
    };
    service
        .apply_notification("n1", &refund, now())
        .await
        .unwrap();
    assert_eq!(
        fake.0.lock().unwrap().revoked,
        vec![(USER.to_owned(), ProductTier::Max)]
    );

    let pack = PurchaseFacts {
        store_ref: "3000".into(),
        transaction_id: "3001".into(),
        ..facts("p.credits.1000", StoreState::Active, PAYER)
    };
    service
        .apply_for_caller(&user(USER), &pack, now())
        .await
        .unwrap();
    assert_eq!(balance(&fake), 1000);
    let pack_refund = PurchaseFacts {
        state: StoreState::Refunded,
        event_at: now() + Duration::hours(1),
        ..pack
    };
    service
        .apply_notification("n2", &pack_refund, now())
        .await
        .unwrap();
    service
        .apply_notification("n3", &pack_refund, now())
        .await
        .unwrap();
    assert_eq!(balance(&fake), 0);
}

#[tokio::test]
async fn a_redelivered_notification_is_a_duplicate() {
    let fake = Fake::default();
    let service = service(&fake);
    let event = facts("p.premium", StoreState::Active, PAYER);
    assert!(matches!(
        service
            .apply_notification("n1", &event, now())
            .await
            .unwrap(),
        Outcome::Applied(_)
    ));
    assert_eq!(
        service
            .apply_notification("n1", &event, now())
            .await
            .unwrap(),
        Outcome::Duplicate
    );
}

#[tokio::test]
async fn a_notification_for_nobody_we_know_is_unmatched() {
    let fake = Fake::default();
    let service = service(&fake);
    let stranger = facts(
        "p.premium",
        StoreState::Active,
        "0193a3f0-0000-7000-8000-0000000000ff",
    );
    assert_eq!(
        service
            .apply_notification("n1", &stranger, now())
            .await
            .unwrap(),
        Outcome::Unmatched
    );
    assert!(fake.0.lock().unwrap().granted.is_empty());
}

#[tokio::test]
async fn sandbox_purchases_need_sandbox_acceptance() {
    let fake = Fake::default();
    let strict = StoreBilling::new(&fake, &fake, products(), false, vec!["*".to_owned()]);
    let mut sandbox = facts("p.premium", StoreState::Active, PAYER);
    sandbox.environment = Environment::Sandbox;
    assert!(matches!(
        strict.apply_for_caller(&user(USER), &sandbox, now()).await,
        Err(StoreBillingError::Refused(Refusal::Sandbox))
    ));
}

#[tokio::test]
async fn a_revoke_keeps_the_tier_while_another_plan_is_live() {
    let fake = Fake::default();
    let service = service(&fake);
    let plan = facts("p.premium", StoreState::Active, PAYER);
    service
        .apply_for_caller(&user(USER), &plan, now())
        .await
        .unwrap();
    fake.0.lock().unwrap().other.paypal = true;
    let expired = PurchaseFacts {
        state: StoreState::Expired,
        event_at: now() + Duration::days(31),
        ..plan
    };
    service
        .apply_notification("n1", &expired, now() + Duration::days(31))
        .await
        .unwrap();
    assert!(fake.0.lock().unwrap().revoked.is_empty());
}

#[tokio::test]
async fn the_sweep_revokes_a_lapsed_plan_with_no_renewal_notice() {
    let fake = Fake::default();
    let service = service(&fake);
    service
        .apply_for_caller(
            &user(USER),
            &facts("p.premium", StoreState::Active, PAYER),
            now(),
        )
        .await
        .unwrap();
    assert_eq!(service.sweep(now()).await.unwrap(), 0);
    assert_eq!(service.sweep(now() + Duration::days(33)).await.unwrap(), 1);
    assert_eq!(
        fake.0.lock().unwrap().revoked,
        vec![(USER.to_owned(), ProductTier::Opus)]
    );
    assert_eq!(service.sweep(now() + Duration::days(34)).await.unwrap(), 0);
}

#[tokio::test]
async fn the_first_store_trial_marks_the_account() {
    let fake = Fake::default();
    let service = service(&fake);
    let mut trial = facts("p.premium", StoreState::Active, PAYER);
    trial.trial = true;
    service
        .apply_for_caller(&user(USER), &trial, now())
        .await
        .unwrap();
    assert_eq!(fake.0.lock().unwrap().trialed, vec![USER.to_owned()]);
}

#[tokio::test]
async fn a_notification_that_failed_is_applied_when_the_store_redelivers() {
    let fake = Fake::default();
    let service = service(&fake);
    let event = facts("p.premium", StoreState::Active, PAYER);
    fake.0.lock().unwrap().fail_grant = true;
    assert!(
        service
            .apply_notification("n1", &event, now())
            .await
            .is_err()
    );
    // Redelivery is not dropped as a duplicate, and now grants.
    service
        .apply_notification("n1", &event, now())
        .await
        .unwrap();
    assert_eq!(
        fake.0.lock().unwrap().granted,
        vec![(USER.to_owned(), ProductTier::Opus)]
    );
    // A third delivery changes nothing.
    assert_eq!(
        service
            .apply_notification("n1", &event, now())
            .await
            .unwrap(),
        Outcome::Duplicate
    );
}

#[tokio::test]
async fn a_phone_plan_reads_back_as_the_subscription() {
    let fake = Fake::default();
    let service = service(&fake);
    assert!(service.status(&user(USER), now()).await.unwrap().is_none());
    let mut plan = facts("p.premium", StoreState::Active, PAYER);
    plan.expires_at = Some(now() + Duration::days(30));
    service
        .apply_for_caller(&user(USER), &plan, now())
        .await
        .unwrap();
    let status = service.status(&user(USER), now()).await.unwrap().unwrap();
    assert_eq!(status.provider, Some(BillingProvider::Apple));
    assert_eq!(status.renewal_date, plan.expires_at);
    assert_eq!(status.interval, Some(BillingInterval::Month));
    // Once it lapses it is no longer the account's plan.
    assert!(
        service
            .status(&user(USER), now() + Duration::days(31))
            .await
            .unwrap()
            .is_none()
    );
}

#[tokio::test]
async fn restoring_expired_history_never_strips_a_plan_it_did_not_grant() {
    let fake = Fake::default();
    let service = service(&fake);
    // The user's access comes from elsewhere; the store only reports a lapsed
    // purchase of theirs that was never live here.
    let lapsed = PurchaseFacts {
        expires_at: Some(now() - Duration::days(40)),
        ..facts("p.max", StoreState::Expired, PAYER)
    };
    service
        .apply_for_caller(&user(USER), &lapsed, now())
        .await
        .unwrap();
    assert!(fake.0.lock().unwrap().revoked.is_empty());
    assert!(fake.0.lock().unwrap().granted.is_empty());
}

#[tokio::test]
async fn a_credit_pack_without_a_paid_plan_is_refused_not_retried() {
    let fake = Fake::default();
    fake.0.lock().unwrap().free_plan = true;
    let service = service(&fake);
    let pack = facts("p.credits.1000", StoreState::Active, PAYER);
    let error = service
        .apply_for_caller(&user(USER), &pack, now())
        .await
        .unwrap_err();
    assert!(matches!(
        error,
        StoreBillingError::Refused(Refusal::PlanRequired)
    ));
    assert_eq!(balance(&fake), 0);
}

#[tokio::test]
async fn an_applied_notification_is_marked_finished() {
    let fake = Fake::default();
    let service = service(&fake);
    let plan = facts("p.max", StoreState::Active, PAYER);
    service
        .apply_for_caller(&user(USER), &plan, now())
        .await
        .unwrap();
    service
        .apply_notification("n1", &plan, now())
        .await
        .unwrap();
    assert_eq!(fake.0.lock().unwrap().finished, vec!["n1".to_owned()]);
}

#[tokio::test]
async fn a_late_renewal_notice_keeps_the_plan_through_the_sweep_grace() {
    let fake = Fake::default();
    let service = service(&fake);
    let mut plan = facts("p.max", StoreState::Active, PAYER);
    plan.expires_at = Some(now() + Duration::days(1));
    service
        .apply_for_caller(&user(USER), &plan, now())
        .await
        .unwrap();
    // One day past the period: inside the two-day grace.
    assert_eq!(service.sweep(now() + Duration::days(2)).await.unwrap(), 0);
    assert!(fake.0.lock().unwrap().revoked.is_empty());
    // Well past it: ended.
    assert_eq!(service.sweep(now() + Duration::days(5)).await.unwrap(), 1);
    assert_eq!(fake.0.lock().unwrap().revoked.len(), 1);
}

#[tokio::test]
async fn a_lower_store_plan_takes_over_when_the_higher_one_ends() {
    let fake = Fake::default();
    let service = service(&fake);
    let max = facts("p.max", StoreState::Active, PAYER);
    service
        .apply_for_caller(&user(USER), &max, now())
        .await
        .unwrap();
    fake.0.lock().unwrap().other.store_products = vec!["p.premium".to_owned()];
    let expired = PurchaseFacts {
        state: StoreState::Expired,
        event_at: now() + Duration::days(31),
        ..max
    };
    service
        .apply_notification("n1", &expired, now() + Duration::days(31))
        .await
        .unwrap();
    let world = fake.0.lock().unwrap();
    assert_eq!(world.revoked, vec![(USER.to_owned(), ProductTier::Max)]);
    assert_eq!(
        world.granted.last(),
        Some(&(USER.to_owned(), ProductTier::Opus))
    );
}

#[tokio::test]
async fn an_equal_or_higher_store_plan_keeps_the_tier_when_one_ends() {
    let fake = Fake::default();
    let service = service(&fake);
    let plan = facts("p.premium", StoreState::Active, PAYER);
    service
        .apply_for_caller(&user(USER), &plan, now())
        .await
        .unwrap();
    fake.0.lock().unwrap().other.store_products = vec!["p.max".to_owned()];
    let expired = PurchaseFacts {
        state: StoreState::Expired,
        event_at: now() + Duration::days(31),
        ..plan
    };
    service
        .apply_notification("n1", &expired, now() + Duration::days(31))
        .await
        .unwrap();
    assert!(fake.0.lock().unwrap().revoked.is_empty());
}

#[tokio::test]
async fn sandbox_purchases_grant_only_to_allowlisted_accounts() {
    let fake = Fake::default();
    let listed = StoreBilling::new(&fake, &fake, products(), true, vec![USER.to_owned()]);
    let mut sandbox = facts("p.premium", StoreState::Active, PAYER);
    sandbox.environment = Environment::Sandbox;
    listed
        .apply_for_caller(&user(USER), &sandbox, now())
        .await
        .unwrap();
    assert_eq!(fake.0.lock().unwrap().granted.len(), 1);
    let mut other = facts("p.premium", StoreState::Active, OTHER_PAYER);
    other.store_ref = "2000".into();
    other.environment = Environment::Sandbox;
    assert!(matches!(
        listed.apply_for_caller(&user(OTHER), &other, now()).await,
        Err(StoreBillingError::Refused(Refusal::Sandbox))
    ));
    // The switch off wins over the list.
    let off = StoreBilling::new(&fake, &fake, products(), false, vec![USER.to_owned()]);
    sandbox.store_ref = "3000".into();
    assert!(matches!(
        off.apply_for_caller(&user(USER), &sandbox, now()).await,
        Err(StoreBillingError::Refused(Refusal::Sandbox))
    ));
}

struct Renewed(Option<PurchaseFacts>);

impl StoreReader for Renewed {
    async fn current(
        &self,
        _: &StoredPurchase,
        _: DateTime<Utc>,
    ) -> Result<Option<PurchaseFacts>, PortError> {
        Ok(self.0.clone())
    }
}

#[tokio::test]
async fn the_sweep_asks_the_store_and_keeps_a_plan_it_renewed() {
    let fake = Fake::default();
    let plan = facts("p.premium", StoreState::Active, PAYER);
    service(&fake)
        .apply_for_caller(&user(USER), &plan, now())
        .await
        .unwrap();
    let later = now() + Duration::days(33);
    let renewed = PurchaseFacts {
        expires_at: Some(later + Duration::days(30)),
        event_at: later,
        ..plan
    };
    let reading = service(&fake).with_reader(Renewed(Some(renewed)));
    assert_eq!(reading.sweep(later).await.unwrap(), 0);
    assert!(fake.0.lock().unwrap().revoked.is_empty());
    // Not renewed (or not readable): the plan ends as before.
    let ended = service(&fake).with_reader(Renewed(None));
    assert_eq!(ended.sweep(later + Duration::days(40)).await.unwrap(), 1);
}
