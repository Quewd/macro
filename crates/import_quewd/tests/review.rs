//! Timestamped review comments: only the file owner reads or writes them.
//! Edits are the person's own and outlive the next sync.
//! `QUEWD_TEST_DATABASE_URL=... cargo test -p import_quewd --features "axum mcp-test" --test review`
#![cfg(all(feature = "axum", feature = "mcp-test"))]
use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::{Request, StatusCode};
use connectors::fake::{FakeConnection, FakeConnectors};
use import_quewd::ids::{foreign_id, link_id};
use import_quewd::inbound::{QuewdRouterState, quewd_router};
use model_user::UserContext;
use quewd_authorization::{
    InternalIdentityClaims, MacroAuthorizationError, MacroAuthorizationService,
    MacroAuthorizationState, ValidatedCredential,
};
use quewd_user_id::cowlike::CowLike as _;
use quewd_user_id::user_id::MacroUserIdStr;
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
impl MacroAuthorizationService for NameIsToken {
    async fn authorize_identity(
        &self,
        jwt: &str,
    ) -> Result<ValidatedCredential, Report<MacroAuthorizationError>> {
        self.authorize(jwt).await.map(ValidatedCredential::session)
    }
    async fn authorize(&self, jwt: &str) -> Result<UserContext, Report<MacroAuthorizationError>> {
        if jwt == "invalid" {
            return Err(Report::new(MacroAuthorizationError::InvalidCredentials));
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
    ) -> Result<Option<UserContext>, Report<MacroAuthorizationError>> {
        Err(Report::new(MacroAuthorizationError::InvalidCredentials))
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
            let user = MacroUserIdStr::parse_from_str(&uid(who))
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
        authorization_state: MacroAuthorizationState::new(Arc::new(NameIsToken)),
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

async fn wipe(db: &sqlx::PgPool, who: &[&str]) {
    let owners: Vec<String> = who.iter().map(|w| uid(w)).collect();
    sqlx::query("DELETE FROM quewd_review_comment WHERE owner_id = ANY($1)")
        .bind(&owners)
        .execute(db)
        .await
        .unwrap();
    clear(db, who).await;
}

/// The one thing that must not break: a comment is only ever seen by the
/// person whose file it is.
#[tokio::test]
async fn comments_belong_to_the_file_owner() {
    let (router, db) = app().await;
    wipe(&db, &["rc-ann", "rc-bob"]).await;
    link(&db, "rc-ann", "file", "clip1", json!({"name": "clip.mp4"})).await;

    let add = |who: &'static str, at: Value, text: &'static str| {
        let router = router.clone();
        async move {
            call(
                &router,
                "POST",
                "/quewd/review-comments",
                Some(who),
                Some(json!({"fileId": "clip1", "atSeconds": at, "body": text})),
            )
            .await
        }
    };

    // The owner comments, later one first, plus one that is about no moment.
    let (status, late) = add("rc-ann", json!(12.5), "  cut here  ").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(late["body"], "cut here");
    assert_eq!(late["atSeconds"], 12.5);
    assert_eq!(add("rc-ann", json!(1.0), "too loud").await.0, StatusCode::OK);
    assert_eq!(add("rc-ann", Value::Null, "overall: good").await.0, StatusCode::OK);

    // Listed by moment, general ones last.
    let (status, list) = get(&router, "/quewd/review-comments?fileId=clip1", "rc-ann").await;
    assert_eq!(status, StatusCode::OK);
    let bodies: Vec<&str> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["body"].as_str().unwrap())
        .collect();
    assert_eq!(bodies, ["too loud", "cut here", "overall: good"]);

    // Someone else cannot read, write or delete them.
    assert_eq!(
        get(&router, "/quewd/review-comments?fileId=clip1", "rc-bob").await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(add("rc-bob", json!(1.0), "hi").await.0, StatusCode::NOT_FOUND);
    let id = late["id"].as_str().unwrap();
    let uri = format!("/quewd/review-comments/{id}");
    assert_eq!(
        call(&router, "DELETE", &uri, Some("rc-bob"), None).await.0,
        StatusCode::NOT_FOUND
    );
    // Signed out is refused.
    assert_eq!(
        call(&router, "GET", "/quewd/review-comments?fileId=clip1", None, None).await.0,
        StatusCode::UNAUTHORIZED
    );

    // Bad input is refused; the owner can delete.
    assert_eq!(add("rc-ann", json!(1.0), "   ").await.0, StatusCode::BAD_REQUEST);
    assert_eq!(add("rc-ann", json!(-3.0), "x").await.0, StatusCode::BAD_REQUEST);
    assert_eq!(
        call(&router, "DELETE", &uri, Some("rc-ann"), None).await.0,
        StatusCode::NO_CONTENT
    );
    let (_, list) = get(&router, "/quewd/review-comments?fileId=clip1", "rc-ann").await;
    assert_eq!(list.as_array().unwrap().len(), 2);
    wipe(&db, &["rc-ann", "rc-bob"]).await;
}
