use wiremock::matchers::{body_partial_json, header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;
use crate::outbound::paypal_api::PayPalCredentials;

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

const ORDER: &str = "0193b3f0-0000-7000-8000-000000000001";

fn completed() -> serde_json::Value {
    json!({
        "id": "5O190127TN364715T",
        "status": "COMPLETED",
        "purchase_units": [{
            "reference_id": ORDER,
            "custom_id": ORDER,
            "amount": {"currency_code": "USD", "value": "150.00"},
            "payments": {"captures": [{
                "id": "3C679366HH908993F",
                "status": "COMPLETED",
                "amount": {"currency_code": "USD", "value": "150.00"}
            }]}
        }]
    })
}

#[tokio::test]
async fn creates_a_capture_order_for_the_exact_price_and_returns_its_approval_page() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("POST"))
        .and(path("/v2/checkout/orders"))
        .and(header("authorization", "Bearer tok"))
        .and(header("PayPal-Request-Id", format!("create-{ORDER}").as_str()))
        .and(body_partial_json(json!({
            "intent": "CAPTURE",
            "purchase_units": [{
                "custom_id": ORDER,
                "amount": {"currency_code": "USD", "value": "400.00"}
            }],
            "application_context": {"return_url": "https://app.local/app/orders/x?paypal=return"}
        })))
        .respond_with(ResponseTemplate::new(201).set_body_json(json!({
            "id": "5O190127TN364715T",
            "status": "CREATED",
            "purchase_units": [{"custom_id": ORDER, "amount": {"currency_code": "USD", "value": "400.00"}}],
            "links": [
                {"rel": "self", "href": "https://api-m.sandbox.paypal.com/v2/checkout/orders/5O190127TN364715T"},
                {"rel": "approve", "href": "https://www.sandbox.paypal.com/checkoutnow?token=5O190127TN364715T"}
            ]
        })))
        .expect(1)
        .mount(&server)
        .await;
    let created = api
        .create_order(&NewPayPalOrder {
            order_id: ORDER.parse().unwrap(),
            description: "Spokesperson — Basic".into(),
            amount_cents: 40_000,
            currency: "USD".into(),
            return_url: "https://app.local/app/orders/x?paypal=return".into(),
            cancel_url: "https://app.local/app/orders/x?paypal=cancel".into(),
        })
        .await
        .unwrap();
    assert_eq!(created.id, "5O190127TN364715T");
    assert_eq!(
        created.approve_url,
        "https://www.sandbox.paypal.com/checkoutnow?token=5O190127TN364715T"
    );
}

#[tokio::test]
async fn an_approve_link_off_paypal_is_refused() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("POST"))
        .and(path("/v2/checkout/orders"))
        .respond_with(ResponseTemplate::new(201).set_body_json(json!({
            "id": "X",
            "status": "CREATED",
            "links": [{"rel": "approve", "href": "https://evil.example/pay"}]
        })))
        .mount(&server)
        .await;
    let result = api
        .create_order(&NewPayPalOrder {
            order_id: ORDER.parse().unwrap(),
            description: String::new(),
            amount_cents: 100,
            currency: "USD".into(),
            return_url: String::new(),
            cancel_url: String::new(),
        })
        .await;
    assert!(matches!(result, Err(PayPalApiError::Unexpected(_))));
}

#[tokio::test]
async fn captures_once_with_the_orders_idempotency_key() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("POST"))
        .and(path("/v2/checkout/orders/5O190127TN364715T/capture"))
        .and(header(
            "PayPal-Request-Id",
            format!("capture-{ORDER}").as_str(),
        ))
        .respond_with(ResponseTemplate::new(201).set_body_json(completed()))
        .expect(1)
        .mount(&server)
        .await;
    let facts = api.capture("5O190127TN364715T", ORDER).await.unwrap();
    assert_eq!(facts.status, PayPalOrderStatus::Completed);
    assert_eq!(facts.custom_id.as_deref(), Some(ORDER));
    assert_eq!(facts.amount_cents, 15_000);
    assert_eq!(facts.captures[0].id, "3C679366HH908993F");
    assert_eq!(facts.captures[0].amount_cents, 15_000);
}

#[tokio::test]
async fn an_already_captured_order_is_read_back() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("POST"))
        .and(path("/v2/checkout/orders/5O190127TN364715T/capture"))
        .respond_with(ResponseTemplate::new(422).set_body_json(json!({
            "name": "UNPROCESSABLE_ENTITY",
            "details": [{"issue": "ORDER_ALREADY_CAPTURED"}]
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/v2/checkout/orders/5O190127TN364715T"))
        .respond_with(ResponseTemplate::new(200).set_body_json(completed()))
        .mount(&server)
        .await;
    let facts = api.capture("5O190127TN364715T", ORDER).await.unwrap();
    assert_eq!(facts.captures[0].status, "COMPLETED");
}

#[tokio::test]
async fn a_missing_order_is_none_and_an_outage_is_an_error() {
    let server = MockServer::start().await;
    let api = api(&server).await;
    Mock::given(method("GET"))
        .and(path("/v2/checkout/orders/GONE"))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/v2/checkout/orders/DOWN"))
        .respond_with(ResponseTemplate::new(503))
        .mount(&server)
        .await;
    assert_eq!(api.order("GONE").await.unwrap(), None);
    assert!(matches!(
        api.order("DOWN").await,
        Err(PayPalApiError::Status(503))
    ));
}
