//! The /quewd routes: auth, scoping per person, linked-only signing.
//! `QUEWD_TEST_DATABASE_URL=... cargo test -p import_quewd --features "axum mcp-test" --test inbound`
#![cfg(all(feature = "axum", feature = "mcp-test"))]
use axum::body::{to_bytes, Body};
use axum::http::{Request, StatusCode};
use axum::Router;
use connectors::fake::{FakeConnection, FakeConnectors};
use import_quewd::inbound::{quewd_router, QuewdRouterState};
use import_quewd::ids::{foreign_id, link_id};
use quewd_authorization::{
    InternalIdentityClaims, MacroAuthorizationError, MacroAuthorizationService, MacroAuthorizationState,
    ValidatedCredential,
};
use quewd_user_id::cowlike::CowLike as _;
use quewd_user_id::user_id::MacroUserIdStr;
use model_user::UserContext;
use rootcause::Report;
use serde_json::Value;
use std::sync::Arc;
use tower::ServiceExt as _;

/// The bearer token is the person's name.
#[derive(Clone)]
struct NameIsToken;
fn uid(name: &str) -> String {
    format!("macro|{name}@example.com")
}
impl MacroAuthorizationService for NameIsToken {
    async fn authorize_identity(&self, jwt: &str) -> Result<ValidatedCredential, Report<MacroAuthorizationError>> {
        self.authorize(jwt).await.map(ValidatedCredential::session)
    }
    async fn authorize(&self, jwt: &str) -> Result<UserContext, Report<MacroAuthorizationError>> {
        if jwt == "invalid" {
            return Err(Report::new(MacroAuthorizationError::InvalidCredentials));
        }
        Ok(UserContext { user_id: uid(jwt), fusion_user_id: Default::default(), permissions: None, organization_id: None })
    }
    async fn authorize_internal(&self, _: &str, _: InternalIdentityClaims) -> Result<Option<UserContext>, Report<MacroAuthorizationError>> {
        Err(Report::new(MacroAuthorizationError::InvalidCredentials))
    }
}

async fn app(connected: bool) -> (Router, sqlx::PgPool) {
    let url = std::env::var("QUEWD_TEST_DATABASE_URL").expect("set QUEWD_TEST_DATABASE_URL");
    let db = sqlx::PgPool::connect(&url).await.unwrap();
    let mut fake = FakeConnectors::new().with_overlay("quewd", "https://quewd.com/mcp");
    if connected {
        for who in ["ann", "bob", "dan", "eve"] {
            let user = MacroUserIdStr::parse_from_str(&uid(who)).unwrap().into_owned();
            fake = fake.with_connection(&user, FakeConnection::server("https://quewd.com/mcp").named("Quewd").with_tools(&["get_library_file_url"]));
        }
    }
    let state = QuewdRouterState {
        connections: Arc::new(fake.build()),
        db: db.clone(),
        authorization_state: MacroAuthorizationState::new(Arc::new(NameIsToken)),
    };
    (quewd_router(state), db)
}

async fn get(router: &Router, uri: &str, token: Option<&str>) -> (StatusCode, Value) {
    let mut req = Request::get(uri);
    if let Some(t) = token {
        req = req.header("authorization", format!("Bearer {t}"));
    }
    let res = router.clone().oneshot(req.body(Body::empty()).unwrap()).await.unwrap();
    let status = res.status();
    let bytes = to_bytes(res.into_body(), usize::MAX).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}

async fn link(db: &sqlx::PgPool, who: &str, kind: &str, id: &str, meta: &str) {
    let owner = uid(who);
    sqlx::query("INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) VALUES ($1,$2,'quewd',$3::jsonb,$4,'user') ON CONFLICT (id) DO NOTHING")
        .bind(link_id(&owner, kind, id)).bind(foreign_id(kind, id)).bind(meta).bind(&owner).execute(db).await.unwrap();
}

#[tokio::test]
async fn routes_refuse_strangers_and_scope_items_to_the_person() {
    let (router, db) = app(true).await;
    sqlx::query("DELETE FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id = ANY($1)")
        .bind(vec![uid("ann"), uid("bob")]).execute(&db).await.unwrap();
    link(&db, "ann", "brand", "b-ann", r#"{"name":"Ann Co"}"#).await;
    link(&db, "bob", "brand", "b-bob", r#"{"name":"Bob Co"}"#).await;

    assert_eq!(get(&router, "/quewd/items?kind=brand", None).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(get(&router, "/quewd/items?kind=brand", Some("invalid")).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(get(&router, "/quewd/items?kind=nonsense", Some("ann")).await.0, StatusCode::BAD_REQUEST);

    let (s, body) = get(&router, "/quewd/items?kind=brand", Some("ann")).await;
    assert_eq!(s, StatusCode::OK);
    let items = body["items"].as_array().unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["quewdId"], "b-ann");
    assert_eq!(items[0]["metadata"]["name"], "Ann Co");
}

#[tokio::test]
async fn file_url_signs_only_files_the_person_has_linked() {
    let (router, db) = app(true).await;
    sqlx::query("DELETE FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id = ANY($1)")
        .bind(vec![uid("ann"), uid("bob")]).execute(&db).await.unwrap();
    link(&db, "bob", "file", "bobs-file", r#"{"name":"x.mp4"}"#).await;
    // Ann never linked it (it is Bob's): refused before any call to quewd.com.
    assert_eq!(get(&router, "/quewd/file-url?fileId=bobs-file", Some("ann")).await.0, StatusCode::BAD_REQUEST);
    assert_eq!(get(&router, "/quewd/file-url?fileId=missing", Some("bob")).await.0, StatusCode::BAD_REQUEST);
    // Bob linked it and is connected: the call is made; the fake answers text, not JSON, so it is a clean 502.
    assert_eq!(get(&router, "/quewd/file-url?fileId=bobs-file", Some("bob")).await.0, StatusCode::BAD_GATEWAY);
}

#[tokio::test]
async fn file_url_says_not_connected_when_quewd_is_not_connected() {
    let (router, db) = app(false).await;
    sqlx::query("DELETE FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id = $1").bind(uid("ann")).execute(&db).await.unwrap();
    link(&db, "ann", "file", "f1", r#"{"name":"a.mp4"}"#).await;
    assert_eq!(get(&router, "/quewd/file-url?fileId=f1", Some("ann")).await.0, StatusCode::CONFLICT);
}

async fn share(db: &sqlx::PgPool, token: &str, files: &[&str], expired: bool) {
    use sha2::{Digest, Sha256};
    sqlx::query("INSERT INTO quewd_share_link (token_sha256, scope, title, file_ids, expires_at) VALUES ($1, 'task', 'Cut', $2, CASE WHEN $3 THEN now() - interval '1 day' END) ON CONFLICT (token_sha256) DO UPDATE SET file_ids = EXCLUDED.file_ids, expires_at = EXCLUDED.expires_at")
        .bind(Sha256::digest(token.as_bytes()).to_vec())
        .bind(files.iter().map(|f| f.to_string()).collect::<Vec<_>>())
        .bind(expired)
        .execute(db).await.unwrap();
}

/// An old review link opens with no sign-in; unknown, expired and
/// not-imported links are a 404 (the page says the link has moved), and a
/// known file is signed through its importer's connection.
#[tokio::test]
async fn share_links_open_signed_out_and_unknown_ones_are_404() {
    let (router, db) = app(true).await;
    sqlx::query("DELETE FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id = ANY($1)")
        .bind(vec![uid("ann"), uid("bob")]).execute(&db).await.unwrap();
    link(&db, "bob", "file", "shared-cut", r#"{"name":"cut.mp4","mime":"video/mp4"}"#).await;
    share(&db, "tok-live", &["shared-cut"], false).await;
    share(&db, "tok-old", &["shared-cut"], true).await;
    share(&db, "tok-unimported", &["never-linked"], false).await;

    assert_eq!(get(&router, "/quewd/share/no-such-token", None).await.0, StatusCode::NOT_FOUND);
    assert_eq!(get(&router, "/quewd/share/tok-old", None).await.0, StatusCode::NOT_FOUND);
    assert_eq!(get(&router, "/quewd/share/tok-unimported", None).await.0, StatusCode::NOT_FOUND);
    // Known and imported: signed with Bob's connection, no caller sign-in. The
    // fake answers text, not JSON, so the call is made and is a clean 502.
    assert_eq!(get(&router, "/quewd/share/tok-live", None).await.0, StatusCode::BAD_GATEWAY);
}

async fn person(db: &sqlx::PgPool, who: &str, n: u128) {
    let id = uuid::Uuid::from_u128(0x5eed_0000 + n);
    let email = format!("{who}@example.com");
    sqlx::query("INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING")
        .bind(id).bind(id.to_string()).bind(&email).bind(format!("cus_{id}")).execute(db).await.unwrap();
    sqlx::query(r#"INSERT INTO "User" (id, email, macro_user_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING"#)
        .bind(uid(who)).bind(&email).bind(id).execute(db).await.unwrap();
}

/// A file delivered in an order opens for its buyer and seller only, and is
/// signed through the seller's (the importer's) connection (own people, so
/// the share-link test's link cleanup can't race it); a file the order
/// never delivered, or anyone else, is a 404 before any call to quewd.com.
#[tokio::test]
async fn order_files_open_for_the_orders_parties_only() {
    let (router, db) = app(true).await;
    person(&db, "dan", 1).await;
    person(&db, "eve", 2).await;
    sqlx::query("DELETE FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id = ANY($1)")
        .bind(vec![uid("dan"), uid("eve")]).execute(&db).await.unwrap();
    link(&db, "eve", "file", "order-cut", r#"{"name":"cut.mp4"}"#).await;
    let order = uuid::Uuid::from_u128(0x0de0_0001);
    sqlx::query("DELETE FROM marketplace_order WHERE id = $1").bind(order).execute(&db).await.unwrap();
    sqlx::query("INSERT INTO marketplace_order (id, store_slug, listing_slug, title, package_key, package_title, amount_cents, currency, buyer_user_id, buyer_name, seller_user_id, seller_name, status, legacy_id) VALUES ($1, 'reelroom', 'spot', 'Spot', 'tier-1', 'Basic', 100, 'USD', $2, 'Ann', $3, 'Bob', 'delivered', 'inbound-test-1')")
        .bind(order).bind(uid("dan")).bind(uid("eve")).execute(&db).await.unwrap();
    sqlx::query(r#"INSERT INTO marketplace_order_delivery (id, order_id, sequence, files) VALUES ($1, $2, 1, '[{"kind":"quewd_file","refId":"order-cut","name":"cut.mp4","linked":true}]')"#)
        .bind(uuid::Uuid::from_u128(0x0de0_0002)).bind(order).execute(&db).await.unwrap();

    let url = |file: &str| format!("/quewd/order-file-url?orderId={order}&fileId={file}");
    assert_eq!(get(&router, &url("order-cut"), None).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(get(&router, &url("order-cut"), Some("carol")).await.0, StatusCode::NOT_FOUND);
    assert_eq!(get(&router, &url("other-file"), Some("dan")).await.0, StatusCode::NOT_FOUND);
    // Dan (buyer) never linked it; it is signed through Eve's connection. The
    // fake answers text, not JSON, so the call is made and is a clean 502.
    assert_eq!(get(&router, &url("order-cut"), Some("dan")).await.0, StatusCode::BAD_GATEWAY);
    assert_eq!(get(&router, &url("order-cut"), Some("eve")).await.0, StatusCode::BAD_GATEWAY);
}
