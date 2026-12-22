//! The teleprompter route over a real order store: the owner reads the scripts
//! they sell, every other account is refused.

use std::sync::Arc;

use axum::{
    Router,
    body::Body,
    extract::FromRef,
    http::{Request, StatusCode},
    routing::get,
};
use chrono::{DateTime, TimeZone, Utc};
use quewd_auth::{
    middleware::decode_jwt::JwtValidationArgs,
    quewd_api_token::{EncodeQuewdApiTokenArgs, encode_quewd_api_token},
};
use quewd_authorization::{
    InternalAuthConfig, NoBotAuthorizer, PgUserApiKeyAuthorizationRepo, PgUserApiKeyAuthorizer,
    QuewdAuthJwtValidator, QuewdAuthorizationState,
};
use quewd_db_migrator::QUEWD_DB_MIGRATIONS;
use serde_json::Value;
use sqlx::PgPool;
use tower::ServiceExt;
use uuid::Uuid;

use super::*;
use crate::domain::marketplace_orders::OrderStatus;
use crate::outbound::marketplace_order_store::PgOrderStore;
use crate::service::marketplace_orders::{Order, OrderStore};
use crate::service::teleprompter::Teleprompter;

const OWNER: &str = "macro|owner@example.com";
const CLIENT: &str = "macro|client@example.com";
const STRANGER: &str = "macro|stranger@example.com";
const BRIEF: &str = "Line one, exactly as typed.\n\n  Line two.  ";

const PRIVATE: &str = include_str!(
    "../../../../../../tooling/xtask/crates/xtask_local/src/local/identity/quewd-api-token.local.private.pem"
);
const PUBLIC: &str = include_str!(
    "../../../../../../tooling/xtask/crates/xtask_local/src/local/identity/quewd-api-token.local.public.pem"
);

#[derive(Clone)]
struct TestState {
    teleprompter: TeleprompterType,
    authorization: QuewdAuthorizationState<AuthorizationService>,
}

impl FromRef<TestState> for TeleprompterType {
    fn from_ref(state: &TestState) -> Self {
        state.teleprompter.clone()
    }
}

impl FromRef<TestState> for QuewdAuthorizationState<AuthorizationService> {
    fn from_ref(state: &TestState) -> Self {
        state.authorization.clone()
    }
}

async fn account(pool: &PgPool, user: &str, n: u128) {
    let id = Uuid::from_u128(n);
    let email = user.trim_start_matches("macro|");
    sqlx::query!(
        "INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES ($1, $2, $3, $4)",
        id,
        id.to_string(),
        email,
        format!("cus_{id}"),
    )
    .execute(pool)
    .await
    .unwrap();
    sqlx::query!(
        r#"INSERT INTO "User" (id, email, macro_user_id) VALUES ($1, $2, $3)"#,
        user,
        email,
        id,
    )
    .execute(pool)
    .await
    .unwrap();
}

fn day(day: u32) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, day, 12, 0, 0).unwrap()
}

/// An order `seller` sells to `buyer`, named `title`.
fn order(id: u128, seller: &str, buyer: &str, title: &str, brief: &str) -> Order {
    Order {
        id: Uuid::from_u128(id),
        store_slug: "store".into(),
        listing_slug: "listing".into(),
        title: title.into(),
        package_key: "tier-1".into(),
        package_title: "Basic".into(),
        words: None,
        amount_cents: 100,
        currency: "USD".into(),
        buyer_user_id: Some(buyer.into()),
        buyer_email: None,
        buyer_name: "Sample Client".into(),
        seller_user_id: Some(seller.into()),
        seller_name: "Seller".into(),
        brief: brief.into(),
        status: OrderStatus::AwaitingPayment,
        delivery_days: 2,
        revisions_allowed: 1,
        revisions_used: 0,
        paypal_order_id: None,
        paypal_approve_url: None,
        paypal_capture_id: None,
        due_at: None,
        paid_at: None,
        requirements_submitted_at: None,
        requirements_reminded_at: None,
        requirements_skipped_at: None,
        delivered_at: None,
        auto_completed_at: None,
        extension_requested_at: None,
        extension_due_at: None,
        extension_reason: None,
        task_id: None,
        created_at: day(1),
    }
}

/// Orders the owner sells (two to film, one unpaid, one refunded, one out for
/// review, one accepted, one waiting on requirements) and one they buy.
async fn seed(pool: &PgPool) {
    for (user, n) in [(OWNER, 1), (CLIENT, 2), (STRANGER, 3)] {
        account(pool, user, n).await;
    }
    let store = PgOrderStore::new(pool.clone());
    for order in [
        order(10, OWNER, CLIENT, "Due later", BRIEF),
        order(11, OWNER, CLIENT, "Due sooner", "Short one"),
        order(17, OWNER, CLIENT, "Waiting on requirements", ""),
        order(12, OWNER, CLIENT, "Not paid", BRIEF),
        order(13, CLIENT, OWNER, "Bought by the owner", BRIEF),
        order(14, OWNER, CLIENT, "Refunded", BRIEF),
        order(15, OWNER, CLIENT, "Delivered", BRIEF),
        order(16, OWNER, CLIENT, "Accepted", BRIEF),
    ] {
        store.insert(&order).await.unwrap();
    }
    for (id, capture, paid) in [
        (10, "C10", day(9)),
        (11, "C11", day(3)),
        (13, "C13", day(2)),
        (14, "C14", day(2)),
        (15, "C15", day(2)),
        (16, "C16", day(2)),
        (17, "C17", day(2)),
    ] {
        assert!(
            store
                .mark_paid(Uuid::from_u128(id), capture, paid)
                .await
                .unwrap()
        );
    }
    let refunded = Uuid::from_u128(14);
    assert!(store.mark_refunded(refunded, day(4)).await.unwrap());
    for (id, from, to) in [
        (15, OrderStatus::InProgress, OrderStatus::Delivered),
        (16, OrderStatus::InProgress, OrderStatus::Delivered),
        (16, OrderStatus::Delivered, OrderStatus::Complete),
    ] {
        let id = Uuid::from_u128(id);
        assert!(store.set_status(id, from, to, day(5)).await.unwrap());
    }
}

fn bearer(user: &str) -> String {
    encode_quewd_api_token(EncodeQuewdApiTokenArgs {
        fusionauth_id: "fixture".into(),
        macro_user_id: user.into(),
        organization_id: None,
        issuer: "fixture".into(),
        private_key: PRIVATE.into(),
        expiry_seconds: 60,
        agent_id: None,
        agent_via: None,
        agent_correlation_id: None,
        agent_session_id: None,
        routine_id: None,
        routine_run: None,
        agent_scope: None,
    })
    .unwrap()
}

/// GET the scripts as `caller`, on a server whose owner is `owner`.
async fn get_scripts(
    pool: &PgPool,
    owner: Option<&str>,
    caller: Option<&str>,
) -> (StatusCode, String) {
    let authorization = QuewdAuthorizationState::new(Arc::new(AuthorizationService::new(
        QuewdAuthJwtValidator::new(JwtValidationArgs::testing_quewd_token("fixture", PUBLIC)),
        InternalAuthConfig {
            api_key: "test-internal-key".to_owned(),
            default_user_id: None,
        },
        NoBotAuthorizer,
        PgUserApiKeyAuthorizer::new(PgUserApiKeyAuthorizationRepo::new(pool.clone())),
    )));
    let router = Router::new()
        .route("/teleprompter/scripts", get(scripts))
        .with_state(TestState {
            teleprompter: Teleprompter::new(PgOrderStore::new(pool.clone()), owner),
            authorization,
        });
    let mut request = Request::get("/teleprompter/scripts");
    if let Some(caller) = caller {
        request = request.header("authorization", format!("Bearer {}", bearer(caller)));
    }
    let response = router
        .oneshot(request.body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let body = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (status, String::from_utf8_lossy(&body).into_owned())
}

/// The one thing that must not break: a client's script reaches no account but
/// the owner's, not even the client who wrote it or another seller.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn only_the_owner_reads_a_clients_script(pool: PgPool) {
    seed(&pool).await;
    for caller in [CLIENT, STRANGER] {
        let (status, body) = get_scripts(&pool, Some(OWNER), Some(caller)).await;
        assert_eq!(
            status,
            StatusCode::OK,
            "{caller} gets an answer, not an error"
        );
        let answer: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(answer["owner"], false, "{caller} is not the owner");
        assert_eq!(answer["scripts"], Value::Array(vec![]));
        assert!(!body.contains("Line one"), "{caller} must see no script");
    }
    let (status, _) = get_scripts(&pool, Some(OWNER), None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn an_unset_owner_turns_it_off_for_everyone(pool: PgPool) {
    seed(&pool).await;
    for owner in [None, Some(""), Some("  ")] {
        let (status, body) = get_scripts(&pool, owner, Some(OWNER)).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains(r#""owner":false"#), "{body}");
    }
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn the_owner_gets_the_orders_to_film_soonest_due_first(pool: PgPool) {
    seed(&pool).await;
    let (status, body) = get_scripts(&pool, Some(OWNER), Some(OWNER)).await;
    assert_eq!(status, StatusCode::OK);
    let body: Value = serde_json::from_str(&body).unwrap();
    let scripts = body["scripts"].as_array().unwrap();
    let titles: Vec<&str> = scripts
        .iter()
        .map(|script| script["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles, ["Due sooner", "Due later"]);
    assert_eq!(body["owner"], true);
    // Only the order out for review may come back.
    assert_eq!(
        body["delivered"],
        serde_json::json!([Uuid::from_u128(15).to_string()])
    );
    // Paid without requirements: nothing to film yet. A brief is the
    // client's own text.
    assert_eq!(scripts[0]["brief"], "Short one");
    assert_eq!(scripts[1]["brief"], BRIEF);
    assert_eq!(scripts[1]["clientName"], "Sample Client");
    assert_eq!(scripts[1]["dueAt"], "2026-12-11T12:00:00Z");
}
