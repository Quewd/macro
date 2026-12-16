use chrono::{Duration, TimeZone, Utc};
use roles_and_permissions::domain::model::{ProductTier, SubscriptionStatus as RoleStatus};
use teams::domain::model::{BillingCadence, SeatPlan};

use super::*;

fn plans() -> PayPalPlans {
    PayPalPlans {
        premium_trial: "P-TRIAL".into(),
        premium_monthly: "P-PREMIUM".into(),
        business_monthly: Some("P-BUSINESS".into()),
        business_yearly: Some(" ".into()),
        max_monthly: None,
        max_yearly: None,
    }
}

fn now() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 9, 12, 0, 0).unwrap()
}

const PAYER: &str = "0193a3f0-0000-7000-8000-000000000001";

fn facts(status: PayPalStatus, plan: &str) -> PayPalSubscriptionFacts {
    PayPalSubscriptionFacts {
        id: "I-1".into(),
        plan_id: plan.into(),
        custom_id: Some(PAYER.into()),
        quantity: 1,
        status,
        start_time: Some(now()),
        next_billing_time: Some(now() + Duration::days(30)),
    }
}

fn stored(status: PayPalStatus) -> StoredSubscription {
    StoredSubscription {
        id: "I-1".into(),
        user_id: "macro|a@b.co".into(),
        plan_id: "P-TRIAL".into(),
        status,
        next_billing_time: Some(now() + Duration::days(30)),
        access_until: None,
        payer: PAYER.parse().unwrap(),
        for_team: false,
        team_id: None,
        quantity: 1,
        duplicate: false,
    }
}

#[test]
fn trial_plan_is_premium_monthly_with_trial() {
    let plans = plans();
    assert_eq!(
        plans.plan_id(SeatPlan::Premium, BillingCadence::Month, true),
        Some("P-TRIAL")
    );
    assert_eq!(
        plans.plan_id(SeatPlan::Premium, BillingCadence::Month, false),
        Some("P-PREMIUM")
    );
    assert_eq!(
        plans.plan_id(SeatPlan::Business, BillingCadence::Year, false),
        None,
        "a blank id is not sold"
    );
    assert_eq!(
        plans.plan_id(SeatPlan::Max, BillingCadence::Month, false),
        None
    );
}

#[test]
fn active_trial_grants_premium_and_uses_the_trial_once() {
    let first = decide(
        &facts(PayPalStatus::Active, "P-TRIAL"),
        Some(&stored(PayPalStatus::ApprovalPending)),
        &plans(),
        now(),
    );
    assert_eq!(
        first,
        Ok(Decision::Grant {
            tier: SeatPlan::Premium.product_tier(),
            started_trial: true
        })
    );
    let again = decide(
        &facts(PayPalStatus::Active, "P-TRIAL"),
        Some(&stored(PayPalStatus::Active)),
        &plans(),
        now(),
    );
    assert_eq!(
        again,
        Ok(Decision::Grant {
            tier: SeatPlan::Premium.product_tier(),
            started_trial: false
        })
    );
}

#[test]
fn business_grants_its_own_tier() {
    let decision = decide(
        &facts(PayPalStatus::Active, "P-BUSINESS"),
        None,
        &plans(),
        now(),
    );
    assert_eq!(
        decision,
        Ok(Decision::Grant {
            tier: SeatPlan::Business.product_tier(),
            started_trial: false
        })
    );
    assert_ne!(
        SeatPlan::Business.product_tier(),
        ProductTier::default(),
        "a paid tier"
    );
}

#[test]
fn pending_approval_grants_nothing() {
    for status in [PayPalStatus::ApprovalPending, PayPalStatus::Approved] {
        assert_eq!(
            decide(&facts(status, "P-TRIAL"), None, &plans(), now()),
            Ok(Decision::Ignore)
        );
    }
}

#[test]
fn unknown_plan_is_refused() {
    assert_eq!(
        decide(
            &facts(PayPalStatus::Active, "P-OTHER"),
            None,
            &plans(),
            now()
        ),
        Err(Refusal::UnknownPlan("I-1".into()))
    );
}

#[test]
fn suspended_revokes_as_past_due() {
    assert_eq!(
        decide(
            &facts(PayPalStatus::Suspended, "P-PREMIUM"),
            None,
            &plans(),
            now()
        ),
        Ok(Decision::Revoke {
            status: RoleStatus::PastDue,
            tier: SeatPlan::Premium.product_tier()
        })
    );
}

#[test]
fn cancel_keeps_access_until_the_stored_period_end() {
    // PayPal drops next_billing_time on cancel; the stored one is the end.
    let mut cancelled = facts(PayPalStatus::Cancelled, "P-TRIAL");
    cancelled.next_billing_time = None;
    let end = now() + Duration::days(30);
    assert_eq!(
        decide(
            &cancelled,
            Some(&stored(PayPalStatus::Active)),
            &plans(),
            now()
        ),
        Ok(Decision::KeepUntil {
            tier: SeatPlan::Premium.product_tier(),
            until: end
        })
    );
    // Once that end passes, it revokes.
    assert_eq!(
        decide(
            &cancelled,
            Some(&stored(PayPalStatus::Active)),
            &plans(),
            end + Duration::seconds(1)
        ),
        Ok(Decision::Revoke {
            status: RoleStatus::Canceled,
            tier: SeatPlan::Premium.product_tier()
        })
    );
}

#[test]
fn cancel_without_any_period_revokes_now() {
    let mut cancelled = facts(PayPalStatus::Cancelled, "P-PREMIUM");
    cancelled.next_billing_time = None;
    assert_eq!(
        decide(&cancelled, None, &plans(), now()),
        Ok(Decision::Revoke {
            status: RoleStatus::Canceled,
            tier: SeatPlan::Premium.product_tier()
        })
    );
}

#[test]
fn expired_revokes() {
    assert!(matches!(
        decide(
            &facts(PayPalStatus::Expired, "P-PREMIUM"),
            None,
            &plans(),
            now()
        ),
        Ok(Decision::Revoke {
            status: RoleStatus::Canceled,
            ..
        })
    ));
}

#[test]
fn owner_is_the_stored_account_whose_payer_id_paypal_echoes() {
    let row = stored(PayPalStatus::ApprovalPending);
    let mine = facts(PayPalStatus::Active, "P-TRIAL");
    assert_eq!(owner(&mine, &row), Ok("macro|a@b.co"));
    // The email is never the custom_id: only the payer's id matches.
    let mut by_email = mine.clone();
    by_email.custom_id = Some("macro|a@b.co".into());
    assert_eq!(
        owner(&by_email, &row),
        Err(Refusal::WrongOwner("I-1".into()))
    );
    let mut missing = mine;
    missing.custom_id = None;
    assert_eq!(
        owner(&missing, &row),
        Err(Refusal::WrongOwner("I-1".into()))
    );
}

#[test]
fn a_deleted_teams_subscription_shares_no_scope() {
    let team = uuid::Uuid::now_v7();
    let mut a = stored(PayPalStatus::Active);
    a.for_team = true;
    a.team_id = Some(team);
    let mut b = a.clone();
    b.id = "I-2".into();
    assert!(a.same_scope(&b));
    let personal = stored(PayPalStatus::Active);
    assert!(!a.same_scope(&personal));
    b.team_id = None;
    a.team_id = None;
    assert!(!a.same_scope(&b));
}

#[test]
fn trial_end_is_thirty_days_after_start_while_in_trial() {
    let active = facts(PayPalStatus::Active, "P-TRIAL");
    assert_eq!(
        trial_end(&active, &plans(), now()),
        Some(now() + Duration::days(30))
    );
    assert_eq!(
        trial_end(&active, &plans(), now() + Duration::days(31)),
        None
    );
    assert_eq!(
        trial_end(&facts(PayPalStatus::Active, "P-PREMIUM"), &plans(), now()),
        None
    );
}

#[test]
fn history_blocks_a_live_or_paid_through_subscription_and_a_second_trial() {
    assert_eq!(
        history(&[stored(PayPalStatus::ApprovalPending)], now()).trial_eligible(),
        true,
        "an abandoned approval is no subscription"
    );
    let active = history(&[stored(PayPalStatus::Active)], now());
    assert!(active.has_existing_subscription);
    assert!(!active.trial_eligible());

    let mut cancelled = stored(PayPalStatus::Cancelled);
    cancelled.access_until = Some(now() + Duration::days(3));
    assert!(history(&[cancelled.clone()], now()).has_existing_subscription);
    cancelled.access_until = Some(now() - Duration::days(1));
    let ended = history(&[cancelled], now());
    assert!(!ended.has_existing_subscription);
    assert!(!ended.trial_eligible(), "no second trial");
}

#[test]
fn staff_see_a_name_for_every_configured_plan() {
    assert_eq!(
        plans().names(),
        [
            ("P-TRIAL".to_owned(), "Premium monthly (trial)".to_owned()),
            ("P-PREMIUM".to_owned(), "Premium monthly".to_owned()),
            ("P-BUSINESS".to_owned(), "Business monthly".to_owned()),
        ]
    );
}

#[test]
fn a_plan_is_sold_once_every_interval_it_is_priced_at_is_configured() {
    // Business has a monthly plan and a blank annual one; Max has neither.
    let mut plans = plans();
    assert!(plans.sells(SeatPlan::Premium));
    assert!(!plans.sells(SeatPlan::Business));
    assert!(!plans.sells(SeatPlan::Max));

    plans.business_yearly = Some("P-BUSINESS-YEAR".into());
    assert!(plans.sells(SeatPlan::Business));
}
