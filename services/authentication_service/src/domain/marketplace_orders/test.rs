use super::*;

fn state(status: OrderStatus) -> OrderState {
    OrderState {
        status,
        revisions_allowed: 1,
        revisions_used: 0,
    }
}

fn package(word_pricing: Option<WordPricing>) -> Package {
    Package {
        key: "tier-1".into(),
        title: "Basic".into(),
        price_cents: 15_000,
        delivery_days: 2,
        revision_count: 1,
        word_pricing,
    }
}

const WORDS: WordPricing = WordPricing {
    included_words: 150,
    words_per_increment: 25,
    price_per_increment_cents: 2_500,
};

#[test]
fn price_is_the_base_up_to_the_included_words() {
    assert_eq!(price_cents(&package(Some(WORDS)), 0), Ok(15_000));
    assert_eq!(price_cents(&package(Some(WORDS)), 150), Ok(15_000));
}

#[test]
fn every_started_step_of_extra_words_costs_one_increment() {
    // The listing's own example: 400 words on Basic = $400.
    assert_eq!(price_cents(&package(Some(WORDS)), 400), Ok(40_000));
    assert_eq!(price_cents(&package(Some(WORDS)), 151), Ok(17_500));
    assert_eq!(price_cents(&package(Some(WORDS)), 175), Ok(17_500));
    assert_eq!(price_cents(&package(Some(WORDS)), 176), Ok(20_000));
}

#[test]
fn a_flat_package_ignores_words_and_absurd_counts_are_refused() {
    assert_eq!(price_cents(&package(None), 900), Ok(15_000));
    assert_eq!(
        price_cents(&package(Some(WORDS)), MAX_WORDS + 1),
        Err(PriceError::TooManyWords)
    );
    let mut free = package(None);
    free.price_cents = 0;
    assert_eq!(price_cents(&free, 10), Err(PriceError::NoPrice));
}

#[test]
fn amounts_round_trip_between_cents_and_paypal_strings() {
    assert_eq!(cents_to_amount(15_000), "150.00");
    assert_eq!(cents_to_amount(17_505), "175.05");
    assert_eq!(amount_to_cents("150.00"), Some(15_000));
    assert_eq!(amount_to_cents("150"), Some(15_000));
    assert_eq!(amount_to_cents("150.5"), Some(15_050));
    assert_eq!(amount_to_cents("175.05"), Some(17_505));
    for bad in ["", "-1.00", "1.001", "1,00", "abc", ".50", "1.-5"] {
        assert_eq!(amount_to_cents(bad), None, "{bad}");
    }
}

#[test]
fn each_step_belongs_to_one_party_and_status() {
    use Action as A;
    use OrderStatus as S;
    assert_eq!(
        step(state(S::AwaitingPayment), Role::Buyer, A::Cancel),
        Ok(S::Canceled)
    );
    assert_eq!(
        step(state(S::AwaitingPayment), Role::Seller, A::Cancel),
        Err(StepRefused::WrongParty)
    );
    assert_eq!(
        step(state(S::InProgress), Role::Buyer, A::Cancel),
        Err(StepRefused::WrongStatus)
    );
    assert_eq!(
        step(state(S::InProgress), Role::Seller, A::Deliver),
        Ok(S::Delivered)
    );
    assert_eq!(
        step(state(S::InRevision), Role::Seller, A::Deliver),
        Ok(S::Delivered)
    );
    assert_eq!(
        step(state(S::InProgress), Role::Buyer, A::Deliver),
        Err(StepRefused::WrongParty)
    );
    assert_eq!(
        step(state(S::AwaitingPayment), Role::Seller, A::Deliver),
        Err(StepRefused::WrongStatus)
    );
    assert_eq!(
        step(state(S::Delivered), Role::Buyer, A::Accept),
        Ok(S::Complete)
    );
    assert_eq!(
        step(state(S::Delivered), Role::Buyer, A::RequestRevision),
        Ok(S::InRevision)
    );
    assert_eq!(
        step(state(S::Complete), Role::Buyer, A::RequestRevision),
        Err(StepRefused::WrongStatus)
    );
    assert_eq!(
        step(state(S::Canceled), Role::Buyer, A::Message),
        Err(StepRefused::WrongStatus)
    );
}

#[test]
fn revisions_stop_at_the_package_allowance() {
    let used_up = OrderState {
        status: OrderStatus::Delivered,
        revisions_allowed: 1,
        revisions_used: 1,
    };
    assert_eq!(
        step(used_up, Role::Buyer, Action::RequestRevision),
        Err(StepRefused::NoRevisionsLeft)
    );
    assert_eq!(
        allowed(used_up, Role::Buyer),
        vec![Action::Message, Action::Accept]
    );
}

#[test]
fn buyer_never_sees_deliver_and_seller_never_sees_pay() {
    for status in [
        OrderStatus::AwaitingPayment,
        OrderStatus::InProgress,
        OrderStatus::Delivered,
        OrderStatus::InRevision,
        OrderStatus::Complete,
        OrderStatus::Canceled,
    ] {
        assert!(!allowed(state(status), Role::Buyer).contains(&Action::Deliver));
        assert!(!allowed(state(status), Role::Seller).contains(&Action::Pay));
        assert!(!allowed(state(status), Role::Seller).contains(&Action::Accept));
    }
    assert_eq!(
        allowed(state(OrderStatus::AwaitingPayment), Role::Buyer),
        vec![Action::Pay, Action::Message, Action::Cancel]
    );
}

fn facts(capture_status: &str, amount: i64) -> PayPalOrderFacts {
    PayPalOrderFacts {
        id: "5O190127TN364715T".into(),
        status: PayPalOrderStatus::Completed,
        custom_id: Some("order-1".into()),
        amount_cents: 15_000,
        currency: "USD".into(),
        captures: vec![CaptureFacts {
            id: "3C679366HH908993F".into(),
            status: capture_status.into(),
            amount_cents: amount,
            currency: "USD".into(),
        }],
        approve_url: None,
    }
}

const EXPECTED: Expected<'static> = Expected {
    order_id: "order-1",
    paypal_order_id: "5O190127TN364715T",
    amount_cents: 15_000,
    currency: "USD",
};

/// Must not break: an order is paid only by a COMPLETED capture of exactly
/// its own PayPal order, custom id, amount and currency.
#[test]
fn only_a_completed_capture_of_exactly_the_order_pays_it() {
    let paid = facts("COMPLETED", 15_000);
    assert_eq!(
        paid_capture(&EXPECTED, &paid).map(|capture| capture.id.as_str()),
        Ok("3C679366HH908993F")
    );

    assert_eq!(
        paid_capture(&EXPECTED, &facts("PENDING", 15_000)),
        Err(NotPaid::NotCaptured)
    );
    assert_eq!(
        paid_capture(&EXPECTED, &facts("COMPLETED", 1_500)),
        Err(NotPaid::WrongAmount)
    );

    let mut cheaper = facts("COMPLETED", 1_500);
    cheaper.amount_cents = 1_500;
    assert_eq!(paid_capture(&EXPECTED, &cheaper), Err(NotPaid::WrongAmount));

    let mut other_currency = facts("COMPLETED", 15_000);
    other_currency.currency = "EUR".into();
    assert_eq!(
        paid_capture(&EXPECTED, &other_currency),
        Err(NotPaid::WrongAmount)
    );

    let mut someone_elses = facts("COMPLETED", 15_000);
    someone_elses.custom_id = Some("order-2".into());
    assert_eq!(
        paid_capture(&EXPECTED, &someone_elses),
        Err(NotPaid::WrongOrder)
    );

    let mut another_paypal_order = facts("COMPLETED", 15_000);
    another_paypal_order.id = "9XX".into();
    assert_eq!(
        paid_capture(&EXPECTED, &another_paypal_order),
        Err(NotPaid::WrongOrder)
    );

    let mut none = facts("COMPLETED", 15_000);
    none.captures.clear();
    assert_eq!(paid_capture(&EXPECTED, &none), Err(NotPaid::NotCaptured));
}

#[test]
fn old_site_states_map_onto_v2_statuses() {
    assert_eq!(
        status_from_legacy("AWAITING_REQUIREMENTS"),
        Some(OrderStatus::AwaitingRequirements)
    );
    assert_eq!(status_from_legacy("READY"), Some(OrderStatus::InProgress));
    assert_eq!(
        status_from_legacy("IN_REVIEW"),
        Some(OrderStatus::Delivered)
    );
    assert_eq!(
        status_from_legacy("IN_REVISION"),
        Some(OrderStatus::InRevision)
    );
    assert_eq!(status_from_legacy("COMPLETE"), Some(OrderStatus::Complete));
    assert_eq!(status_from_legacy("CANCELED"), Some(OrderStatus::Canceled));
    assert_eq!(status_from_legacy("NOPE"), None);
}

#[test]
fn stored_status_names_round_trip() {
    for status in [
        OrderStatus::AwaitingPayment,
        OrderStatus::AwaitingRequirements,
        OrderStatus::InProgress,
        OrderStatus::Delivered,
        OrderStatus::InRevision,
        OrderStatus::Complete,
        OrderStatus::Canceled,
        OrderStatus::Refunded,
    ] {
        assert_eq!(OrderStatus::parse(status.as_str()), Some(status));
    }
}

#[test]
fn only_a_full_refund_or_reversal_of_the_orders_capture_refunds_it() {
    let capture = "3C679366HH908993F";
    assert_eq!(
        capture_refunded(&facts("REFUNDED", 15_000), capture),
        Some(true)
    );
    assert_eq!(
        capture_refunded(&facts("REVERSED", 15_000), capture),
        Some(true)
    );
    assert_eq!(
        capture_refunded(&facts("PARTIALLY_REFUNDED", 15_000), capture),
        Some(false)
    );
    assert_eq!(
        capture_refunded(&facts("COMPLETED", 15_000), capture),
        Some(false)
    );
    // Another capture's refund says nothing about this order.
    assert_eq!(capture_refunded(&facts("REFUNDED", 15_000), "other"), None);
}

#[test]
fn a_refunded_order_is_final() {
    for role in [Role::Buyer, Role::Seller] {
        assert!(allowed(state(OrderStatus::Refunded), role).is_empty());
    }
}

#[test]
fn a_paid_order_without_a_brief_waits_on_requirements() {
    assert_eq!(status_after_payment(""), OrderStatus::AwaitingRequirements);
    assert_eq!(
        status_after_payment("  \n "),
        OrderStatus::AwaitingRequirements
    );
    assert_eq!(
        status_after_payment("Script attached"),
        OrderStatus::InProgress
    );
}

#[test]
fn only_the_buyer_sends_requirements_and_only_while_they_are_missing() {
    use Action as A;
    use OrderStatus as S;
    let waiting = state(S::AwaitingRequirements);
    assert_eq!(
        step(waiting, Role::Buyer, A::SubmitRequirements),
        Ok(S::InProgress)
    );
    assert_eq!(
        step(waiting, Role::Seller, A::SubmitRequirements),
        Err(StepRefused::WrongParty)
    );
    for status in [S::AwaitingPayment, S::InProgress, S::Delivered, S::Complete] {
        assert_eq!(
            step(state(status), Role::Buyer, A::SubmitRequirements),
            Err(StepRefused::WrongStatus),
            "{status:?}"
        );
    }
    // No requirements, no work to hand over.
    assert_eq!(
        step(waiting, Role::Seller, A::Deliver),
        Err(StepRefused::WrongStatus)
    );
    assert_eq!(
        allowed(waiting, Role::Buyer),
        vec![A::SubmitRequirements, A::Message]
    );
    assert_eq!(
        allowed(waiting, Role::Seller),
        vec![A::Message, A::LinkTask]
    );
}

#[test]
fn only_the_seller_puts_a_paid_order_on_a_task() {
    use Action as A;
    use OrderStatus as S;
    for status in [
        S::AwaitingRequirements,
        S::InProgress,
        S::Delivered,
        S::InRevision,
        S::Complete,
    ] {
        assert_eq!(step(state(status), Role::Seller, A::LinkTask), Ok(status));
        assert_eq!(
            step(state(status), Role::Buyer, A::LinkTask),
            Err(StepRefused::WrongParty)
        );
    }
    for status in [S::AwaitingPayment, S::Canceled, S::Refunded] {
        assert_eq!(
            step(state(status), Role::Seller, A::LinkTask),
            Err(StepRefused::WrongStatus)
        );
    }
}
