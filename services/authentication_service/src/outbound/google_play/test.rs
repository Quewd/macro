use base64::Engine;
use chrono::Duration;
use serde_json::json;
use wiremock::matchers::{header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;

const TOKEN: &str = "0193a3f0-0000-7000-8000-000000000001";

fn now() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 18, 12, 0, 0).unwrap()
}

fn sub(state: &str, expiry: DateTime<Utc>) -> String {
    json!({
        "subscriptionState": state,
        "latestOrderId": "GPA.1",
        "externalAccountIdentifiers": {"obfuscatedExternalAccountId": TOKEN.to_uppercase()},
        "lineItems": [{"productId": "p.premium", "expiryTime": expiry.to_rfc3339(),
                       "offerDetails": {"offerTags": ["trial"]}}],
    })
    .to_string()
}

#[test]
fn an_active_or_cancelled_but_unexpired_subscription_is_live() {
    for state in ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_CANCELED"] {
        let facts =
            subscription_facts(&sub(state, now() + Duration::days(5)), "tok", now()).unwrap();
        assert_eq!(facts.state, StoreState::Active, "{state}");
        assert_eq!(facts.store_ref, "tok");
        assert_eq!(facts.account_token.as_deref(), Some(TOKEN));
        assert!(facts.trial);
        assert_eq!(facts.environment, Environment::Production);
    }
}

#[test]
fn held_paused_pending_and_lapsed_subscriptions_are_not_live() {
    let future = now() + Duration::days(5);
    for (state, expected) in [
        ("SUBSCRIPTION_STATE_ON_HOLD", StoreState::Expired),
        ("SUBSCRIPTION_STATE_PAUSED", StoreState::Expired),
        ("SUBSCRIPTION_STATE_EXPIRED", StoreState::Expired),
        ("SUBSCRIPTION_STATE_PENDING", StoreState::Pending),
        ("SUBSCRIPTION_STATE_IN_GRACE_PERIOD", StoreState::Grace),
    ] {
        assert_eq!(
            subscription_facts(&sub(state, future), "tok", now())
                .unwrap()
                .state,
            expected,
            "{state}"
        );
    }
    // Active at Google but past its expiry at our clock.
    assert_eq!(
        subscription_facts(
            &sub("SUBSCRIPTION_STATE_ACTIVE", now() - Duration::hours(1)),
            "tok",
            now()
        )
        .unwrap()
        .state,
        StoreState::Expired
    );
}

#[test]
fn a_test_purchase_is_sandbox() {
    let mut body: serde_json::Value =
        serde_json::from_str(&sub("SUBSCRIPTION_STATE_ACTIVE", now() + Duration::days(1))).unwrap();
    body["testPurchase"] = json!({});
    assert_eq!(
        subscription_facts(&body.to_string(), "tok", now())
            .unwrap()
            .environment,
        Environment::Sandbox
    );
}

#[test]
fn a_pack_is_active_when_purchased_and_refunded_when_cancelled() {
    let body = |state: i64| {
        json!({"purchaseState": state, "orderId": "GPA.2", "purchaseType": 0,
               "obfuscatedExternalAccountId": TOKEN})
        .to_string()
    };
    let active = product_facts(&body(0), "p.credits.1000", "tok", now()).unwrap();
    assert_eq!(active.state, StoreState::Active);
    assert_eq!(active.transaction_id, "GPA.2");
    assert_eq!(active.environment, Environment::Sandbox);
    assert_eq!(
        product_facts(&body(1), "p.credits.1000", "tok", now())
            .unwrap()
            .state,
        StoreState::Refunded
    );
    assert_eq!(
        product_facts(&body(2), "p.credits.1000", "tok", now())
            .unwrap()
            .state,
        StoreState::Pending
    );
}

fn push(notice: serde_json::Value) -> Vec<u8> {
    let data = base64::engine::general_purpose::STANDARD.encode(notice.to_string());
    json!({"message": {"data": data, "messageId": "m-1"}, "subscription": "s"})
        .to_string()
        .into_bytes()
}

#[test]
fn pushes_name_what_to_re_read() {
    let parsed = parse_push(
        &push(json!({"packageName": "com.quewd.mobile", "eventTimeMillis": "1000",
            "subscriptionNotification": {"purchaseToken": "t", "subscriptionId": "p.premium", "notificationType": 4}})),
        "com.quewd.mobile",
    )
    .unwrap();
    assert_eq!(parsed.id, "m-1");
    assert_eq!(
        parsed.rtdn,
        Rtdn::Subscription {
            purchase_token: "t".into(),
            product_id: "p.premium".into()
        }
    );
    let voided = parse_push(
        &push(json!({"packageName": "com.quewd.mobile",
            "voidedPurchaseNotification": {"purchaseToken": "t", "orderId": "o", "productType": 2}})),
        "com.quewd.mobile",
    )
    .unwrap();
    assert_eq!(
        voided.rtdn,
        Rtdn::Voided {
            purchase_token: "t".into(),
            product_type: 2
        }
    );
    assert_eq!(
        parse_push(
            &push(
                json!({"packageName": "com.quewd.mobile", "testNotification": {"version": "1.0"}})
            ),
            "com.quewd.mobile"
        )
        .unwrap()
        .rtdn,
        Rtdn::Test
    );
}

#[test]
fn a_push_for_another_app_is_dropped_and_garbage_is_refused() {
    for notice in [
        json!({"packageName": "com.other", "testNotification": {}}),
        json!({"packageName": "com.other",
            "subscriptionNotification": {"purchaseToken": "t", "subscriptionId": "p"}}),
        json!({"packageName": "com.quewd.mobile"}),
    ] {
        assert_eq!(
            parse_push(&push(notice), "com.quewd.mobile").unwrap().rtdn,
            Rtdn::Ignored
        );
    }
    assert!(parse_push(b"nope", "com.quewd.mobile").is_err());
}

fn config() -> GooglePlayConfig {
    // A throwaway RSA key made for this test only.
    let key = openssl::rsa::Rsa::generate(2048).unwrap();
    GooglePlayConfig {
        package_name: "com.quewd.mobile".into(),
        service_account: ServiceAccount {
            client_email: "svc-account.example".into(),
            private_key: String::from_utf8(key.private_key_to_pem().unwrap()).unwrap(),
        },
        push_audience: "https://example.test/webhooks/store/google".into(),
        push_email: "push-account.example".into(),
    }
}

#[tokio::test]
async fn it_reads_a_subscription_with_a_service_account_token() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({"access_token": "at", "expires_in": 3600})),
        )
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path(
            "/applications/com.quewd.mobile/purchases/subscriptionsv2/tokens/tok",
        ))
        .and(header("authorization", "Bearer at"))
        .respond_with(ResponseTemplate::new(200).set_body_string(sub(
            "SUBSCRIPTION_STATE_ACTIVE",
            Utc::now() + Duration::days(3),
        )))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/applications/com.quewd.mobile/purchases/subscriptions/p.premium/tokens/tok:acknowledge"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;
    let play = GooglePlay::with_urls(
        config(),
        server.uri(),
        format!("{}/token", server.uri()),
        format!("{}/certs", server.uri()),
    )
    .unwrap();
    let facts = play.subscription("tok", Utc::now()).await.unwrap();
    assert_eq!(facts.state, StoreState::Active);
    // The token is reused for the second call (the token mock expects one hit).
    play.acknowledge_subscription("p.premium", "tok")
        .await
        .unwrap();
}

#[tokio::test]
async fn an_unknown_purchase_is_an_error_not_a_grant() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({"access_token": "at", "expires_in": 3600})),
        )
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;
    let play = GooglePlay::with_urls(
        config(),
        server.uri(),
        format!("{}/token", server.uri()),
        format!("{}/certs", server.uri()),
    )
    .unwrap();
    assert!(matches!(
        play.subscription("forged", Utc::now()).await,
        Err(GooglePlayError::Status(404))
    ));
}

#[tokio::test]
async fn a_push_without_googles_token_is_refused() {
    let server = MockServer::start().await;
    let play = GooglePlay::with_urls(
        config(),
        server.uri(),
        format!("{}/token", server.uri()),
        format!("{}/certs", server.uri()),
    )
    .unwrap();
    for header in ["", "Bearer", "Bearer not.a.jwt", "Basic abc"] {
        assert!(
            matches!(
                play.verify_push(header).await,
                Err(GooglePlayError::PushRefused)
            ),
            "{header}"
        );
    }
}
