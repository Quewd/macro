//! A client's portal: the owner makes a private link for one client; the
//! client sees only the files in that client's Assets folder and opens each on
//! the guest review page.
//! `QUEWD_TEST_DATABASE_URL=... cargo test -p import_quewd --features "axum mcp-test" --test portal`
#![cfg(all(feature = "axum", feature = "mcp-test"))]
use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::{Request, StatusCode};
use connectors::fake::{FakeConnection, FakeConnectors};
use import_quewd::ids::{foreign_id, link_id};
use import_quewd::inbound::{QuewdRouterState, quewd_router};
use model_user::UserContext;
use quewd_authorization::{
    InternalIdentityClaims, QuewdAuthorizationError, QuewdAuthorizationService,
    QuewdAuthorizationState, ValidatedCredential,
};
use quewd_user_id::cowlike::CowLike as _;
use quewd_user_id::user_id::QuewdUserIdStr;
use rootcause::Report;
use serde_json::{Value, json};
use std::sync::Arc;
use tower::ServiceExt as _;

/// The bearer token is the person's name.
#[derive(Clone)]
struct NameIsToken;
fn uid(name: &str) -> String {
    format!("macro|{name}@example.com")
}
impl QuewdAuthorizationService for NameIsToken {
    async fn authorize_identity(
        &self,
        jwt: &str,
    ) -> Result<ValidatedCredential, Report<QuewdAuthorizationError>> {
        self.authorize(jwt).await.map(ValidatedCredential::session)
    }
    async fn authorize(&self, jwt: &str) -> Result<UserContext, Report<QuewdAuthorizationError>> {
        if jwt == "invalid" {
            return Err(Report::new(QuewdAuthorizationError::InvalidCredentials));
        }
        Ok(UserContext {
            user_id: uid(jwt),
            fusion_user_id: Default::default(),
            permissions: None,
            organization_id: None,
        })
    }
    async fn authorize_internal(
        &self,
        _: &str,
        _: InternalIdentityClaims,
    ) -> Result<Option<UserContext>, Report<QuewdAuthorizationError>> {
        Err(Report::new(QuewdAuthorizationError::InvalidCredentials))
    }
}

async fn app() -> (Router, sqlx::PgPool) {
    #[expect(
        clippy::disallowed_methods,
        reason = "the test runner sets the database URL"
    )]
    let url = std::env::var("QUEWD_TEST_DATABASE_URL").expect("set QUEWD_TEST_DATABASE_URL");
    let db = sqlx::PgPool::connect(&url).await.unwrap();
    let mut fake = FakeConnectors::new().with_overlay("quewd", "https://quewd.com/mcp");
    if true {
        for who in ["ann", "bob", "fay"] {
            let user = QuewdUserIdStr::parse_from_str(&uid(who))
                .unwrap()
                .into_owned();
            fake = fake.with_connection(
                &user,
                FakeConnection::server("https://quewd.com/mcp")
                    .named("Quewd")
                    .with_tools(&["get_library_file_url"]),
            );
        }
    }
    let state = QuewdRouterState {
        connections: Arc::new(fake.build()),
        db: db.clone(),
        authorization_state: QuewdAuthorizationState::new(Arc::new(NameIsToken)),
        media: None,
    };
    (quewd_router(state), db)
}

async fn call(
    router: &Router,
    method: &str,
    uri: &str,
    token: Option<&str>,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut req = Request::builder().method(method).uri(uri);
    if let Some(t) = token {
        req = req.header("authorization", format!("Bearer {t}"));
    }
    let body = match body {
        Some(b) => {
            req = req.header("content-type", "application/json");
            Body::from(b.to_string())
        }
        None => Body::empty(),
    };
    let res = router
        .clone()
        .oneshot(req.body(body).unwrap())
        .await
        .unwrap();
    let status = res.status();
    let bytes = to_bytes(res.into_body(), usize::MAX).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn get(router: &Router, uri: &str, who: &str) -> (StatusCode, Value) {
    call(router, "GET", uri, Some(who), None).await
}

async fn clear(db: &sqlx::PgPool, who: &[&str]) {
    let owners: Vec<String> = who.iter().map(|w| uid(w)).collect();
    sqlx::query("DELETE FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id = ANY($1)")
        .bind(&owners).execute(db).await.unwrap();
}
async fn link(db: &sqlx::PgPool, who: &str, kind: &str, id: &str, meta: Value) {
    let owner = uid(who);
    sqlx::query("INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) VALUES ($1,$2,'quewd',$3,$4,'user')")
        .bind(link_id(&owner, kind, id)).bind(foreign_id(kind, id)).bind(meta).bind(&owner)
        .execute(db).await.unwrap();
}

async fn wipe_portals(db: &sqlx::PgPool, who: &[&str]) {
    let owners: Vec<String> = who.iter().map(|w| uid(w)).collect();
    sqlx::query("DELETE FROM quewd_portal_link WHERE owner_id = ANY($1)")
        .bind(&owners).execute(db).await.unwrap();
    sqlx::query("DELETE FROM quewd_share_link WHERE owner_id = ANY($1)")
        .bind(&owners).execute(db).await.unwrap();
    clear(db, who).await;
}

fn names(view: &Value) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for p in view["projects"].as_array().unwrap() {
        for f in p["files"].as_array().unwrap() {
            out.push(format!("{}/{}", p["name"].as_str().unwrap(), f["name"].as_str().unwrap()));
        }
    }
    for f in view["files"].as_array().unwrap() {
        out.push(f["name"].as_str().unwrap().to_owned());
    }
    out.sort();
    out
}

/// The one thing that must not break: a portal shows, and opens, only files
/// inside that client's folder of that owner.
#[tokio::test]
async fn a_portal_shows_only_its_own_clients_files() {
    let (router, db) = app().await;
    let people = ["pt-ann", "pt-bob"];
    wipe_portals(&db, &people).await;
    // Ann: clients acme (with a project folder), beta, and a lookalike "acme-two"
    // whose folder id sorts first; a file outside Clients.
    link(&db, "pt-ann", "brand", "b-acme", json!({"name": "Acme", "slug": "acme"})).await;
    link(&db, "pt-ann", "brand", "b-beta", json!({"name": "beta"})).await;
    link(&db, "pt-ann", "project", "p1", json!({"name": "Launch", "brandId": "b-acme"})).await;
    link(&db, "pt-ann", "project", "p2", json!({"name": "Other", "brandId": "b-beta"})).await;
    link(&db, "pt-ann", "folder", "f-clients", json!({"name": "Clients", "path": "Clients"})).await;
    link(&db, "pt-ann", "folder", "f-acme", json!({"name": "acme", "path": "Clients/acme"})).await;
    link(&db, "pt-ann", "folder", "f-promo", json!({"name": "Promo", "path": "Clients/acme/Promo"})).await;
    link(&db, "pt-ann", "folder", "f-a0", json!({"name": "acme-two", "path": "Clients/acme-two"})).await;
    link(&db, "pt-ann", "folder", "f-beta", json!({"name": "beta", "path": "Clients/beta"})).await;
    link(&db, "pt-ann", "folder", "f-misc", json!({"name": "acme", "path": "Misc/acme"})).await;
    link(&db, "pt-ann", "file", "a1", json!({"name": "intro.mp4", "folderId": "f-acme", "size": 10})).await;
    link(&db, "pt-ann", "file", "a2", json!({"name": "promo-v1.mp4", "folderId": "f-promo"})).await;
    link(&db, "pt-ann", "file", "a3", json!({"name": "hidden.mp4", "folderId": "f-acme", "local": {"hidden": "true"}})).await;
    link(&db, "pt-ann", "file", "t1", json!({"name": "two.mp4", "folderId": "f-a0"})).await;
    link(&db, "pt-ann", "file", "b1", json!({"name": "beta.mp4", "folderId": "f-beta"})).await;
    link(&db, "pt-ann", "file", "m1", json!({"name": "misc.mp4", "folderId": "f-misc"})).await;
    // Bob has a client of the same name and the same folder path.
    link(&db, "pt-bob", "brand", "b-acme", json!({"name": "Acme"})).await;
    link(&db, "pt-bob", "folder", "f-acme", json!({"name": "acme", "path": "Clients/acme"})).await;
    link(&db, "pt-bob", "file", "x1", json!({"name": "bobs.mp4", "folderId": "f-acme"})).await;

    // Only the owner of the client makes its portal; signed out is refused.
    let make = |who: Option<&'static str>, brand: &'static str| {
        let router = router.clone();
        async move {
            call(&router, "POST", "/quewd/portal-links", who, Some(json!({"brandId": brand}))).await
        }
    };
    assert_eq!(make(None, "b-acme").await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(make(Some("pt-bob"), "b-beta").await.0, StatusCode::NOT_FOUND);
    let (status, made) = make(Some("pt-ann"), "b-acme").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(made["folderPath"], "Clients/acme");
    let token = made["token"].as_str().unwrap().to_owned();

    // Signed out, the client sees exactly its own files, grouped by project.
    let (status, view) = call(&router, "GET", &format!("/quewd/portal/{token}"), None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(view["client"], "Acme");
    assert_eq!(names(&view), ["Promo/promo-v1.mp4", "intro.mp4"]);
    let projects: Vec<&str> = view["projects"].as_array().unwrap().iter().map(|p| p["name"].as_str().unwrap()).collect();
    assert_eq!(projects, ["Launch", "Promo"]);
    assert!(view["files"][0]["status"] == "toReview");

    // It opens a review link for its own file, the same one each time...
    let open = |file: &'static str| {
        let router = router.clone();
        let uri = format!("/quewd/portal/{token}/review");
        async move { call(&router, "POST", &uri, None, Some(json!({"fileId": file}))).await }
    };
    let (status, first) = open("a1").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(open("a1").await.1, first);
    let review = first["token"].as_str().unwrap();
    let (status, shared) = call(&router, "GET", &format!("/quewd/share/{review}/comments"), None, None).await;
    assert_eq!(status, StatusCode::OK, "{shared}");
    // ...and never one for any other file: another client, a lookalike folder,
    // a file outside Clients, a hidden file, or another owner's file.
    for other in ["t1", "b1", "m1", "a3", "x1", "nope"] {
        assert_eq!(open(other).await.0, StatusCode::NOT_FOUND, "{other}");
    }

    // An approval on the review page shows as Approved in the portal.
    let (status, _) = call(&router, "POST", &format!("/quewd/share/{review}/approve"), None, Some(json!({"name": "Client"}))).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, view) = call(&router, "GET", &format!("/quewd/portal/{token}"), None, None).await;
    assert_eq!(view["files"][0]["status"], "approved");

    // The owner sees it is live; a new link replaces the old one and closes
    // the review links the old one opened.
    let (_, live) = get(&router, "/quewd/portal-links?brandId=b-acme", "pt-ann").await;
    assert_eq!(live["live"], true);
    assert_eq!(get(&router, "/quewd/portal-links?brandId=b-acme", "pt-bob").await.1["live"], false);
    let (_, again) = make(Some("pt-ann"), "b-acme").await;
    let token2 = again["token"].as_str().unwrap();
    assert_ne!(token2, token);
    assert_eq!(call(&router, "GET", &format!("/quewd/portal/{token}"), None, None).await.0, StatusCode::NOT_FOUND);
    assert_eq!(call(&router, "GET", &format!("/quewd/share/{review}/comments"), None, None).await.0, StatusCode::NOT_FOUND);
    assert_eq!(call(&router, "GET", &format!("/quewd/portal/{token2}"), None, None).await.0, StatusCode::OK);

    // Turning it off closes it; someone else cannot turn it off.
    assert_eq!(call(&router, "DELETE", "/quewd/portal-links/b-acme", Some("pt-bob"), None).await.0, StatusCode::NO_CONTENT);
    assert_eq!(call(&router, "GET", &format!("/quewd/portal/{token2}"), None, None).await.0, StatusCode::OK);
    assert_eq!(call(&router, "DELETE", "/quewd/portal-links/b-acme", Some("pt-ann"), None).await.0, StatusCode::NO_CONTENT);
    assert_eq!(call(&router, "GET", &format!("/quewd/portal/{token2}"), None, None).await.0, StatusCode::NOT_FOUND);
    assert_eq!(call(&router, "GET", "/quewd/portal/garbage", None, None).await.0, StatusCode::NOT_FOUND);

    // A client with no folder of its own gets no portal, and is told why.
    link(&db, "pt-ann", "brand", "b-none", json!({"name": "Nobody"})).await;
    let (status, why) = make(Some("pt-ann"), "b-none").await;
    assert_eq!(status, StatusCode::CONFLICT, "{why}");
    wipe_portals(&db, &people).await;
}

/// Two clients never share one folder: a client is pinned to its own
/// `Clients/<name>` folder when its link is made, a slug never borrows another
/// client's folder, and a second client of the same name is refused.
#[tokio::test]
async fn two_clients_never_share_one_folder() {
    let (router, db) = app().await;
    let people = ["pt-cat"];
    wipe_portals(&db, &people).await;
    link(&db, "pt-cat", "brand", "b-acme", json!({"name": "Acme"})).await;
    link(&db, "pt-cat", "brand", "b-inc", json!({"name": "Acme Inc", "slug": "acme"})).await;
    link(&db, "pt-cat", "folder", "f-clients", json!({"name": "Clients", "path": "Clients"})).await;
    link(&db, "pt-cat", "folder", "f-acme", json!({"name": "acme", "path": "Clients/acme"})).await;
    link(&db, "pt-cat", "folder", "f-beta", json!({"name": "beta", "path": "Clients/beta"})).await;
    link(&db, "pt-cat", "file", "a1", json!({"name": "acme-cut.mp4", "folderId": "f-acme"})).await;
    link(&db, "pt-cat", "file", "a2", json!({"name": "acme-v2.mp4", "folderId": "f-acme"})).await;
    let make = |brand: &'static str| {
        let router = router.clone();
        async move {
            call(&router, "POST", "/quewd/portal-links", Some("pt-cat"), Some(json!({"brandId": brand}))).await
        }
    };

    // Acme Inc has no folder of its own: its slug must not open Acme's.
    let (status, refused) = make("b-inc").await;
    assert_eq!(status, StatusCode::CONFLICT, "{refused}");
    assert_eq!(get(&router, "/quewd/portal-links?brandId=b-inc", "pt-cat").await.1["live"], false);

    // Acme gets its folder, and the owner is told which one.
    let (status, made) = make("b-acme").await;
    assert_eq!(status, StatusCode::OK, "{made}");
    assert_eq!(made["folderPath"], "Clients/acme");
    let token = made["token"].as_str().unwrap().to_owned();
    let portal = format!("/quewd/portal/{token}");
    let (_, view) = call(&router, "GET", &portal, None, None).await;
    assert_eq!(names(&view), ["acme-cut.mp4", "acme-v2.mp4"]);

    // A second client named like Acme cannot take the same folder, and while
    // it exists Acme's link cannot be remade onto that folder either.
    link(&db, "pt-cat", "brand", "b-dup", json!({"name": " ACME"})).await;
    assert_eq!(make("b-dup").await.0, StatusCode::CONFLICT);
    assert_eq!(make("b-acme").await.0, StatusCode::CONFLICT);
    assert_eq!(call(&router, "GET", &portal, None, None).await.0, StatusCode::OK);

    // Approved counts only this portal's own reviews, not other links the
    // owner sent for the same file.
    sqlx::query("INSERT INTO quewd_share_link (token_sha256, scope, title, file_ids, owner_id, approved_at, approved_by) VALUES (sha256('pt-cat-elsewhere'::bytea), 'file', 'x', ARRAY['a2'], $1, now(), 'someone')")
        .bind(uid("pt-cat")).execute(&db).await.unwrap();
    let (_, view) = call(&router, "GET", &portal, None, None).await;
    let statuses: Vec<&str> = view["files"].as_array().unwrap().iter().map(|f| f["status"].as_str().unwrap()).collect();
    assert_eq!(statuses, ["toReview", "toReview"]);

    // A file moved out of the client's folder closes its review link.
    let (_, opened) = call(&router, "POST", &format!("{portal}/review"), None, Some(json!({"fileId": "a1"}))).await;
    let review = opened["token"].as_str().unwrap().to_owned();
    assert_eq!(call(&router, "GET", &format!("/quewd/share/{review}/comments"), None, None).await.0, StatusCode::OK);
    sqlx::query("UPDATE foreign_entity SET metadata = jsonb_set(metadata, '{local}', '{\"folderId\": \"f-beta\"}') WHERE stored_for_id = $1 AND foreign_entity_id = 'file:a1'")
        .bind(uid("pt-cat")).execute(&db).await.unwrap();
    assert_eq!(call(&router, "GET", &format!("/quewd/share/{review}/comments"), None, None).await.0, StatusCode::NOT_FOUND);
    assert_eq!(call(&router, "POST", &format!("/quewd/share/{review}/approve"), None, Some(json!({"name": "C"}))).await.0, StatusCode::NOT_FOUND);

    // Archiving the client closes its portal and the review links it opened.
    let (_, opened) = call(&router, "POST", &format!("{portal}/review"), None, Some(json!({"fileId": "a2"}))).await;
    let review2 = opened["token"].as_str().unwrap().to_owned();
    assert_eq!(call(&router, "GET", &format!("/quewd/share/{review2}/comments"), None, None).await.0, StatusCode::OK);
    sqlx::query("UPDATE foreign_entity SET metadata = jsonb_set(metadata, '{local}', '{\"archived\": true}') WHERE stored_for_id = $1 AND foreign_entity_id = 'brand:b-acme'")
        .bind(uid("pt-cat")).execute(&db).await.unwrap();
    assert_eq!(call(&router, "GET", &portal, None, None).await.0, StatusCode::NOT_FOUND);
    assert_eq!(call(&router, "GET", &format!("/quewd/share/{review2}/comments"), None, None).await.0, StatusCode::NOT_FOUND);
    wipe_portals(&db, &people).await;
}
