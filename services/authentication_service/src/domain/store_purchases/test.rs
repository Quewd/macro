use chrono::{Duration, TimeZone};

use super::*;

const PAYER: &str = "0193a3f0-0000-7000-8000-000000000001";

fn now() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 18, 12, 0, 0).unwrap()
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

fn facts(product: &str, state: StoreState) -> PurchaseFacts {
    PurchaseFacts {
        platform: Platform::Apple,
        store_ref: "1000".into(),
        transaction_id: "1001".into(),
        product_id: product.into(),
        account_token: Some(PAYER.into()),
        environment: Environment::Production,
        state,
        trial: false,
        expires_at: Some(now() + Duration::days(30)),
        event_at: now(),
    }
}

fn stored(product: &str, state: StoreState) -> StoredPurchase {
    StoredPurchase {
        id: Uuid::nil(),
        platform: Platform::Apple,
        store_ref: "1000".into(),
        user_id: "macro|buyer@example.com".into(),
        payer: PAYER.parse().unwrap(),
        product_id: product.into(),
        state,
        expires_at: Some(now() + Duration::days(30)),
        last_event_at: now() - Duration::days(1),
        credits_granted: false,
        credits_reversed: false,
        trial: false,
    }
}

#[test]
fn products_parse_and_reject_bad_entries() {
    let products = products();
    assert_eq!(
        products.kind("p.premium"),
        Some(ProductKind::Plan(ProductTier::Opus))
    );
    assert_eq!(
        products.kind("p.credits.1000"),
        Some(ProductKind::Credits(1000))
    );
    assert_eq!(products.kind("other"), None);
    assert_eq!(StoreProducts::from_json("nope"), Err(ProductsError::Json));
    assert_eq!(
        StoreProducts::from_json(r#"[{"id":"x","kind":"plan","tier":"free"}]"#),
        Err(ProductsError::Entry("x".into()))
    );
    assert_eq!(
        StoreProducts::from_json(r#"[{"id":"x","kind":"credits","cents":0}]"#),
        Err(ProductsError::Entry("x".into()))
    );
    assert_eq!(
        StoreProducts::from_json(
            r#"[{"id":"x","kind":"plan","tier":"max"},{"id":"x","kind":"plan","tier":"max"}]"#
        ),
        Err(ProductsError::Duplicate("x".into()))
    );
}

#[test]
fn only_the_token_of_the_caller_owns_a_purchase() {
    let payer: Uuid = PAYER.parse().unwrap();
    let mut facts = facts("p.premium", StoreState::Active);
    assert_eq!(check_owner(&facts, payer), Ok(()));
    facts.account_token = Some("0193a3f0-0000-7000-8000-000000000002".into());
    assert_eq!(
        check_owner(&facts, payer),
        Err(Refusal::WrongOwner("1000".into()))
    );
    facts.account_token = None;
    assert!(check_owner(&facts, payer).is_err());
    facts.account_token = Some("not-a-uuid".into());
    assert!(check_owner(&facts, payer).is_err());
}

#[test]
fn a_live_plan_grants_its_tier() {
    assert_eq!(
        decide(
            &facts("p.max", StoreState::Active),
            None,
            &products(),
            false,
            now()
        ),
        Ok(Decision::Grant {
            tier: ProductTier::Max,
            started_trial: false
        })
    );
    assert!(matches!(
        decide(
            &facts("p.max", StoreState::Grace),
            None,
            &products(),
            false,
            now()
        ),
        Ok(Decision::Grant { .. })
    ));
}

#[test]
fn the_first_trial_marks_the_account_and_a_second_does_not() {
    let mut trial = facts("p.premium", StoreState::Active);
    trial.trial = true;
    assert_eq!(
        decide(&trial, None, &products(), false, now()),
        Ok(Decision::Grant {
            tier: ProductTier::Opus,
            started_trial: true
        })
    );
    // The account already trialed (PayPal or an earlier store plan).
    assert_eq!(
        decide(&trial, None, &products(), true, now()),
        Ok(Decision::Grant {
            tier: ProductTier::Opus,
            started_trial: false
        })
    );
    // A renewal event of the lineage that started the trial is not a new one.
    let mut was_trial = stored("p.premium", StoreState::Active);
    was_trial.trial = true;
    assert_eq!(
        decide(&trial, Some(&was_trial), &products(), false, now()),
        Ok(Decision::Grant {
            tier: ProductTier::Opus,
            started_trial: false
        })
    );
}

#[test]
fn ended_refunded_or_lapsed_plans_revoke() {
    for state in [
        StoreState::Expired,
        StoreState::Revoked,
        StoreState::Refunded,
    ] {
        let holding = stored("p.premium", StoreState::Active);
        assert_eq!(
            decide(
                &facts("p.premium", state),
                Some(&holding),
                &products(),
                false,
                now()
            ),
            Ok(Decision::Revoke {
                status: RoleStatus::Canceled,
                tier: ProductTier::Opus
            })
        );
        // A lineage that never held access has nothing to take away.
        assert_eq!(
            decide(&facts("p.premium", state), None, &products(), false, now()),
            Ok(Decision::Ignore)
        );
    }
    // The store says active but the period is over at our clock.
    let mut lapsed = facts("p.premium", StoreState::Active);
    lapsed.expires_at = Some(now() - Duration::minutes(1));
    assert!(matches!(
        decide(
            &lapsed,
            Some(&stored("p.premium", StoreState::Active)),
            &products(),
            false,
            now()
        ),
        Ok(Decision::Revoke { .. })
    ));
    assert_eq!(
        decide(
            &facts("p.premium", StoreState::Pending),
            None,
            &products(),
            false,
            now()
        ),
        Ok(Decision::Ignore)
    );
}

#[test]
fn an_older_event_never_moves_the_state() {
    let stored = stored("p.premium", StoreState::Active);
    let mut late = facts("p.premium", StoreState::Expired);
    late.event_at = stored.last_event_at - Duration::hours(1);
    assert_eq!(
        decide(&late, Some(&stored), &products(), false, now()),
        Ok(Decision::Ignore)
    );
}

#[test]
fn a_pack_books_its_credits_once() {
    let pack = facts("p.credits.1000", StoreState::Active);
    let expect = Decision::GrantCredits {
        ledger_id: ledger_id(Platform::Apple, "1001", false),
        cents: 1000,
    };
    assert_eq!(decide(&pack, None, &products(), false, now()), Ok(expect));
    let mut booked = stored("p.credits.1000", StoreState::Active);
    booked.credits_granted = true;
    assert_eq!(
        decide(&pack, Some(&booked), &products(), false, now()),
        Ok(Decision::Ignore)
    );
}

#[test]
fn a_refunded_pack_takes_back_only_credits_it_gave_and_only_once() {
    let refund = facts("p.credits.1000", StoreState::Refunded);
    // Never booked: nothing to take back.
    assert_eq!(
        decide(&refund, None, &products(), false, now()),
        Ok(Decision::Ignore)
    );
    let mut booked = stored("p.credits.1000", StoreState::Active);
    booked.credits_granted = true;
    assert_eq!(
        decide(&refund, Some(&booked), &products(), false, now()),
        Ok(Decision::ReverseCredits {
            ledger_id: ledger_id(Platform::Apple, "1001", true),
            cents: 1000
        })
    );
    booked.credits_reversed = true;
    assert_eq!(
        decide(&refund, Some(&booked), &products(), false, now()),
        Ok(Decision::Ignore)
    );
}

#[test]
fn unknown_products_grant_nothing() {
    assert_eq!(
        decide(
            &facts("other", StoreState::Active),
            None,
            &products(),
            false,
            now()
        ),
        Err(Refusal::UnknownProduct("other".into()))
    );
}

#[test]
fn ledger_ids_are_stable_and_distinct() {
    let grant = ledger_id(Platform::Apple, "1001", false);
    assert_eq!(grant, ledger_id(Platform::Apple, "1001", false));
    assert_ne!(grant, ledger_id(Platform::Apple, "1001", true));
    assert_ne!(grant, ledger_id(Platform::Google, "1001", false));
    assert_ne!(grant, ledger_id(Platform::Apple, "1002", false));
}

#[test]
fn a_plan_renews_monthly_unless_it_says_yearly() {
    let products = StoreProducts::from_json(
        r#"[{"id":"m","kind":"plan","tier":"business"},
            {"id":"y","kind":"plan","tier":"business","interval":"year"},
            {"id":"c","kind":"credits","cents":1000}]"#,
    )
    .unwrap();
    assert_eq!(products.interval("m"), Some("month"));
    assert_eq!(products.interval("y"), Some("year"));
    assert_eq!(products.interval("c"), None);
    // A pack has no interval, and a plan's must be one we know.
    assert!(
        StoreProducts::from_json(r#"[{"id":"c","kind":"credits","cents":5,"interval":"year"}]"#)
            .is_err()
    );
    assert!(
        StoreProducts::from_json(r#"[{"id":"p","kind":"plan","tier":"max","interval":"week"}]"#)
            .is_err()
    );
}
