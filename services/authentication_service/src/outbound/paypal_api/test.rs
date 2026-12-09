use std::num::NonZeroU64;

use wiremock::matchers::{body_partial_json, header, header_exists, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;

async fn api(server: &MockServer) -> HttpPayPalApi {
    Mock::given(method("POST"))
        .and(path("/v1/oauth2/token"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({"access_token": "tok", "expires_in": 3600})),
        )
        .mount(server)
        .await;
    HttpPayPalApi::with_base(
        PayPalCredentials {
            client_id: "id".into(),
            client_secret: "secret".into(),
            webhook_id: "WH-1".into(),
        },
        server.uri(),
    )
    .unwrap()
}

fn new_subscription() -> NewSubscription {
    NewSubscription {
        plan_id: "P-TRIAL".into(),
        custom_id: "macro|buyer@example.com".into(),
        quantity: NonZeroU64::MIN,
        return_url: "https://app.local/app/onboarding?subscriptionSuccess=true".into(),
        cancel_url: "https://app.local/app/onboarding?subscriptionCancel=true".into(),
        request_id: "req-1".into(),
    }
}

#[tokio::test]
async fn creates_a_subscription_on_the_plan_and_returns_its_approval_page() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("POST"))
        .and(path("/v1/billing/subscriptions"))
        .and(header("authorization", "Bearer tok"))
        .and(header("PayPal-Request-Id", "req-1"))
        .and(body_partial_json(json!({
            "plan_id": "P-TRIAL",
            "custom_id": "macro|buyer@example.com",
            "application_context": {
                "return_url": "https://app.local/app/onboarding?subscriptionSuccess=true",
                "user_action": "SUBSCRIBE_NOW"
            }
        })))
        .respond_with(ResponseTemplate::new(201).set_body_json(json!({
            "id": "I-ABC",
            "status": "APPROVAL_PENDING",
            "links": [
                {"rel": "approve", "href": "https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA-1"},
                {"rel": "self", "href": "https://api-m.sandbox.paypal.com/v1/billing/subscriptions/I-ABC"}
            ]
        })))
        .expect(1)
        .mount(&server)
        .await;

    let created = api.create_subscription(&new_subscription()).await.unwrap();
    assert_eq!(created.id, "I-ABC");
    assert_eq!(
        created.approve_url,
        "https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA-1"
    );
}

#[tokio::test]
async fn refuses_an_approval_link_off_paypal() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("POST"))
        .and(path("/v1/billing/subscriptions"))
        .respond_with(ResponseTemplate::new(201).set_body_json(json!({
            "id": "I-ABC",
            "links": [{"rel": "approve", "href": "https://evil.example/approve"}]
        })))
        .mount(&server)
        .await;
    assert!(matches!(
        api.create_subscription(&new_subscription()).await,
        Err(PayPalApiError::Unexpected(_))
    ));
}

#[tokio::test]
async fn reads_a_subscription_and_treats_404_as_none() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("GET"))
        .and(path("/v1/billing/subscriptions/I-ABC"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "id": "I-ABC",
            "plan_id": "P-TRIAL",
            "custom_id": "macro|buyer@example.com",
            "status": "ACTIVE",
            "start_time": "2026-12-09T12:00:00Z",
            "billing_info": {"next_billing_time": "2027-01-08T10:00:00Z"}
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/v1/billing/subscriptions/I-NONE"))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;

    let facts = api.subscription("I-ABC").await.unwrap().unwrap();
    assert_eq!(facts.status, PayPalStatus::Active);
    assert_eq!(facts.plan_id, "P-TRIAL");
    assert_eq!(facts.custom_id.as_deref(), Some("macro|buyer@example.com"));
    assert_eq!(
        facts.next_billing_time.map(|time| time.to_rfc3339()),
        Some("2027-01-08T10:00:00+00:00".to_owned())
    );
    assert_eq!(api.subscription("I-NONE").await.unwrap(), None);
}

#[tokio::test]
async fn verifies_a_webhook_with_paypal() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("POST"))
        .and(path("/v1/notifications/verify-webhook-signature"))
        .and(header_exists("authorization"))
        .and(body_partial_json(json!({
            "webhook_id": "WH-1",
            "transmission_id": "t-1",
            "webhook_event": {"event_type": "BILLING.SUBSCRIPTION.ACTIVATED"}
        })))
        .respond_with(
            ResponseTemplate::new(200).set_body_json(json!({"verification_status": "SUCCESS"})),
        )
        .mount(&server)
        .await;
    let signature = WebhookSignature {
        transmission_id: "t-1".into(),
        ..Default::default()
    };
    assert!(
        api.verify_webhook(
            &signature,
            r#"{"event_type":"BILLING.SUBSCRIPTION.ACTIVATED"}"#
        )
        .await
        .unwrap()
    );
    assert!(!api.verify_webhook(&signature, "not json").await.unwrap());
}

#[tokio::test]
async fn a_failed_verification_is_false() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("POST"))
        .and(path("/v1/notifications/verify-webhook-signature"))
        .respond_with(
            ResponseTemplate::new(200).set_body_json(json!({"verification_status": "FAILURE"})),
        )
        .mount(&server)
        .await;
    assert!(
        !api.verify_webhook(&WebhookSignature::default(), "{}")
            .await
            .unwrap()
    );
}

#[tokio::test]
async fn cancel_accepts_an_already_cancelled_subscription() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("POST"))
        .and(path("/v1/billing/subscriptions/I-ABC/cancel"))
        .respond_with(ResponseTemplate::new(422))
        .mount(&server)
        .await;
    api.cancel("I-ABC").await.unwrap();
}

/// R11: every completed payment of a duplicate subscription is refunded in
/// full; refunded ones are left alone.
#[tokio::test]
async fn refunds_each_completed_payment_of_a_subscription() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("GET"))
        .and(path("/v1/billing/subscriptions/I-ABC/transactions"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "transactions": [
                {"id": "SALE-1", "status": "COMPLETED"},
                {"id": "SALE-0", "status": "REFUNDED"}
            ]
        })))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/v1/payments/sale/SALE-1/refund"))
        .respond_with(ResponseTemplate::new(201).set_body_json(json!({"state": "completed"})))
        .expect(1)
        .mount(&server)
        .await;
    assert_eq!(api.refund_payments("I-ABC").await.unwrap(), 1);
}

/// R14: a 401 (bad or expired credentials) on verification is an outage,
/// not a forged webhook, so PayPal retries it.
#[tokio::test]
async fn verification_with_bad_credentials_is_an_error_not_false() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("POST"))
        .and(path("/v1/notifications/verify-webhook-signature"))
        .respond_with(ResponseTemplate::new(401))
        .mount(&server)
        .await;
    assert!(
        api.verify_webhook(&WebhookSignature::default(), "{}")
            .await
            .is_err()
    );
}

/// R21 (second review 5): only "already refunded" counts as nothing left to
/// give back; any other refusal is an error, logged and retried.
#[tokio::test]
async fn only_an_already_refunded_sale_counts_as_refunded() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("GET"))
        .and(path("/v1/billing/subscriptions/I-ABC/transactions"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "transactions": [
                {"id": "SALE-1", "status": "COMPLETED"},
                {"id": "SALE-2", "status": "COMPLETED"}
            ]
        })))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/v1/payments/sale/SALE-1/refund"))
        .respond_with(ResponseTemplate::new(400).set_body_json(json!({
            "name": "TRANSACTION_ALREADY_REFUNDED",
            "message": "Requested transaction has already been fully refunded."
        })))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/v1/payments/sale/SALE-2/refund"))
        .respond_with(ResponseTemplate::new(422).set_body_json(json!({
            "name": "UNPROCESSABLE_ENTITY",
            "details": [{"issue": "INSUFFICIENT_FUNDS"}]
        })))
        .mount(&server)
        .await;
    assert!(api.refund_payments("I-ABC").await.is_err());
}
