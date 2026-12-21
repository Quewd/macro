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
        media: Some(import_quewd::media::MediaSigner::new(
            "https://r2.example.com",
            "unused",
            "unused",
            "media",
        )),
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
    // Decisions outlive their link, so they are cleared by owner.
    sqlx::query("DELETE FROM quewd_review_decision WHERE owner_id = ANY($1)")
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
    assert_eq!(
        add("rc-ann", json!(1.0), "too loud").await.0,
        StatusCode::OK
    );
    assert_eq!(
        add("rc-ann", Value::Null, "overall: good").await.0,
        StatusCode::OK
    );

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
        get(&router, "/quewd/review-comments?fileId=clip1", "rc-bob")
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        add("rc-bob", json!(1.0), "hi").await.0,
        StatusCode::NOT_FOUND
    );
    let id = late["id"].as_str().unwrap();
    let uri = format!("/quewd/review-comments/{id}");
    assert_eq!(
        call(&router, "DELETE", &uri, Some("rc-bob"), None).await.0,
        StatusCode::NOT_FOUND
    );
    // Signed out is refused.
    assert_eq!(
        call(
            &router,
            "GET",
            "/quewd/review-comments?fileId=clip1",
            None,
            None
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );

    // Bad input is refused; the owner can delete.
    assert_eq!(
        add("rc-ann", json!(1.0), "   ").await.0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        add("rc-ann", json!(-3.0), "x").await.0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        call(&router, "DELETE", &uri, Some("rc-ann"), None).await.0,
        StatusCode::NO_CONTENT
    );
    let (_, list) = get(&router, "/quewd/review-comments?fileId=clip1", "rc-ann").await;
    assert_eq!(list.as_array().unwrap().len(), 2);
    wipe(&db, &["rc-ann", "rc-bob"]).await;
}

/// A link the owner sends: only the owner makes one; a guest with the link
/// (and only that link) comments by name and approves; the owner sees it all.
#[tokio::test]
async fn a_guest_comments_and_approves_only_through_the_owners_link() {
    let (router, db) = app().await;
    wipe(&db, &["sh-ann", "sh-bob"]).await;
    link(&db, "sh-ann", "file", "clip9", json!({"name": "cut.mp4"})).await;

    // Only the owner makes a link.
    let make = |who: &'static str| {
        let router = router.clone();
        async move {
            call(
                &router,
                "POST",
                "/quewd/review-shares",
                Some(who),
                Some(json!({"fileId": "clip9"})),
            )
            .await
        }
    };
    assert_eq!(make("sh-bob").await.0, StatusCode::NOT_FOUND);
    let (status, made) = make("sh-ann").await;
    assert_eq!(status, StatusCode::OK);
    let token = made["token"].as_str().unwrap().to_owned();

    // The guest needs no sign-in; a made-up token is nothing.
    let guest_add = |token: &str, name: &str, body: &str| {
        let router = router.clone();
        let uri = format!("/quewd/share/{token}/comments");
        let payload = json!({"name": name, "atSeconds": 3.5, "body": body});
        async move { call(&router, "POST", &uri, None, Some(payload)).await }
    };
    let (status, c) = guest_add(&token, "  Dana ", "logo too small").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(c["authorName"], "Dana");
    assert_eq!(
        guest_add("not-a-token", "Dana", "x").await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        guest_add(&token, "  ", "x").await.0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        guest_add(&token, "Dana", "  ").await.0,
        StatusCode::BAD_REQUEST
    );

    // The owner sees the guest's comment with the name; another person does not.
    let (_, list) = get(&router, "/quewd/review-comments?fileId=clip9", "sh-ann").await;
    assert_eq!(list[0]["body"], "logo too small");
    assert_eq!(list[0]["authorName"], "Dana");
    assert_eq!(
        get(&router, "/quewd/review-comments?fileId=clip9", "sh-bob")
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    let (_, seen) = call(
        &router,
        "GET",
        &format!("/quewd/share/{token}/comments"),
        None,
        None,
    )
    .await;
    assert_eq!(seen.as_array().unwrap().len(), 1);

    // The first approval stands.
    let approve = |name: &'static str| {
        let router = router.clone();
        let uri = format!("/quewd/share/{token}/approve");
        async move {
            call(&router, "POST", &uri, None, Some(json!({"name": name})))
                .await
                .0
        }
    };
    assert_eq!(approve("Dana").await, StatusCode::NO_CONTENT);
    assert_eq!(approve("Eve").await, StatusCode::NO_CONTENT);
    let who: String =
        sqlx::query_scalar("SELECT approved_by FROM quewd_share_link WHERE owner_id = $1")
            .bind(uid("sh-ann"))
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(who, "Dana");

    sqlx::query("DELETE FROM quewd_share_link WHERE owner_id = $1")
        .bind(uid("sh-ann"))
        .execute(&db)
        .await
        .unwrap();
    wipe(&db, &["sh-ann", "sh-bob"]).await;
}

/// The one thing that must not break for client links: no download link is
/// ever handed out before the client approved (except to the file's owner),
/// approval is final, and a link decides on nothing but its own video.
#[tokio::test]
async fn no_download_before_approval_and_decisions_stay_on_their_link() {
    let (router, db) = app().await;
    let who = ["dl-ann", "dl-bob"];
    wipe(&db, &who).await;
    sqlx::query("DELETE FROM quewd_share_link WHERE owner_id = ANY($1)")
        .bind(who.iter().map(|w| uid(w)).collect::<Vec<_>>())
        .execute(&db)
        .await
        .unwrap();
    link(
        &db,
        "dl-ann",
        "file",
        "clip7",
        json!({"name": "final cut.mp4", "bucket": "media", "key": "u/clip7.mp4"}),
    )
    .await;
    link(&db, "dl-bob", "file", "clip8", json!({"name": "other.mp4"})).await;

    let make = || {
        let router = router.clone();
        async move {
            let (status, made) = call(
                &router,
                "POST",
                "/quewd/review-shares",
                Some("dl-ann"),
                Some(json!({"fileId": "clip7"})),
            )
            .await;
            assert_eq!(status, StatusCode::OK);
            made["token"].as_str().unwrap().to_owned()
        }
    };
    let token = make().await;
    let other = make().await;
    let at = |path: &str| format!("/quewd/share/{token}/{path}");

    // Before approval: no download link for a guest or another signed-in person.
    assert_eq!(
        call(&router, "GET", &at("download"), None, None).await.0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        call(&router, "GET", &at("download"), Some("dl-bob"), None)
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    let (_, access) = call(&router, "GET", &at("access"), None, None).await;
    assert_eq!(access, json!({"member": false, "canDownload": false}));
    // The owner already has the file: allowed, and told they are a member.
    let (_, access) = call(&router, "GET", &at("access"), Some("dl-ann"), None).await;
    assert_eq!(access, json!({"member": true, "canDownload": true}));
    assert_eq!(
        call(&router, "GET", &at("download"), Some("dl-ann"), None)
            .await
            .0,
        StatusCode::OK
    );

    // Revisions need a name and a note; a made-up token decides nothing.
    let revise = |uri: String, body: Value| {
        let router = router.clone();
        async move { call(&router, "POST", &uri, None, Some(body)).await.0 }
    };
    assert_eq!(
        revise(at("revisions"), json!({"name": "Dana"})).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        revise(at("revisions"), json!({"name": " ", "note": "x"})).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        revise(
            "/quewd/share/not-a-token/revisions".into(),
            json!({"name": "Dana", "note": "x"})
        )
        .await,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        revise(
            at("revisions"),
            json!({"name": "Dana", "note": " music louder "})
        )
        .await,
        StatusCode::NO_CONTENT
    );
    // Still no download after a request for revisions.
    assert_eq!(
        call(&router, "GET", &at("download"), None, None).await.0,
        StatusCode::FORBIDDEN
    );

    // The owner sees the decision; nobody else can read it.
    let (status, decisions) = get(&router, "/quewd/review-decisions?fileId=clip7", "dl-ann").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(decisions[0]["decision"], "revisions");
    assert_eq!(decisions[0]["name"], "Dana");
    assert_eq!(decisions[0]["note"], "music louder");
    assert_eq!(
        get(&router, "/quewd/review-decisions?fileId=clip7", "dl-bob")
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        get(&router, "/quewd/review-decisions?fileId=clip8", "dl-ann")
            .await
            .0,
        StatusCode::NOT_FOUND
    );

    // Approve: final. A second approval changes nothing; revisions are refused.
    assert_eq!(
        revise(at("approve"), json!({"name": "Dana"})).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        revise(at("approve"), json!({"name": "Eve"})).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        revise(at("revisions"), json!({"name": "Eve", "note": "one more"})).await,
        StatusCode::CONFLICT
    );
    let (_, decisions) = get(&router, "/quewd/review-decisions?fileId=clip7", "dl-ann").await;
    let kinds: Vec<&str> = decisions
        .as_array()
        .unwrap()
        .iter()
        .map(|d| d["decision"].as_str().unwrap())
        .collect();
    assert_eq!(kinds, ["approved", "revisions"]);
    assert_eq!(decisions[0]["name"], "Dana");

    // Now the guest may download.
    let (_, access) = call(&router, "GET", &at("access"), None, None).await;
    assert_eq!(access, json!({"member": false, "canDownload": true}));
    let (status, got) = call(&router, "GET", &at("download"), None, None).await;
    assert_eq!(status, StatusCode::OK, "{got}");
    let url = got["url"].as_str().unwrap();
    assert!(
        url.contains("u/clip7.mp4") && url.contains("response-content-disposition=attachment"),
        "{url}"
    );
    assert_eq!(got["attachment"], true);
    assert_eq!(got["name"], "final cut.mp4");

    // Another link to the same video has its own decision: still locked.
    let other_dl = format!("/quewd/share/{other}/download");
    assert_eq!(
        call(&router, "GET", &other_dl, None, None).await.0,
        StatusCode::FORBIDDEN
    );

    // A file the owner moved to Trash closes its link, download included.
    sqlx::query("UPDATE foreign_entity SET metadata = jsonb_set(metadata, '{local}', '{\"hidden\": \"true\"}') WHERE stored_for_id = $1")
        .bind(uid("dl-ann"))
        .execute(&db)
        .await
        .unwrap();
    assert_eq!(
        call(&router, "GET", &at("download"), None, None).await.0,
        StatusCode::NOT_FOUND
    );

    sqlx::query("DELETE FROM quewd_share_link WHERE owner_id = ANY($1)")
        .bind(who.iter().map(|w| uid(w)).collect::<Vec<_>>())
        .execute(&db)
        .await
        .unwrap();
    wipe(&db, &who).await;
}

/// A request for revisions racing an approval never lands after it: the
/// approval holds the link, the request waits, then sees it and is refused.
#[tokio::test]
async fn revisions_racing_an_approval_are_refused() {
    let (router, db) = app().await;
    wipe(&db, &["race-ann"]).await;
    sqlx::query("DELETE FROM quewd_share_link WHERE owner_id = $1")
        .bind(uid("race-ann"))
        .execute(&db)
        .await
        .unwrap();
    link(
        &db,
        "race-ann",
        "file",
        "race1",
        json!({"name": "race.mp4"}),
    )
    .await;
    let (_, made) = call(
        &router,
        "POST",
        "/quewd/review-shares",
        Some("race-ann"),
        Some(json!({"fileId": "race1"})),
    )
    .await;
    let token = made["token"].as_str().unwrap().to_owned();
    let digest = {
        use sha2::{Digest as _, Sha256};
        Sha256::digest(token.as_bytes()).to_vec()
    };

    // An approval in flight: written, not yet committed.
    let mut approving = db.begin().await.unwrap();
    sqlx::query(
        "INSERT INTO quewd_review_decision (id, link_sha256, owner_id, file_id, decision, name) \
         VALUES ($1, $2, $3, 'race1', 'approved', 'Dana')",
    )
    .bind(uuid::Uuid::now_v7())
    .bind(&digest)
    .bind(uid("race-ann"))
    .execute(&mut *approving)
    .await
    .unwrap();
    sqlx::query("UPDATE quewd_share_link SET approved_at = now(), approved_by = 'Dana' WHERE token_sha256 = $1")
        .bind(&digest)
        .execute(&mut *approving)
        .await
        .unwrap();

    let revise = tokio::spawn({
        let router = router.clone();
        let path = format!("/quewd/share/{token}/revisions");
        async move {
            call(
                &router,
                "POST",
                &path,
                None,
                Some(json!({"name": "Eve", "note": "one more change"})),
            )
            .await
            .0
        }
    });
    // Let the request reach the link before the approval commits.
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    approving.commit().await.unwrap();

    assert_eq!(revise.await.unwrap(), StatusCode::CONFLICT);
    let kinds: Vec<String> = sqlx::query_scalar(
        "SELECT decision FROM quewd_review_decision WHERE link_sha256 = $1 ORDER BY created_at",
    )
    .bind(&digest)
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(kinds, ["approved"]);
}

/// A link takes at most 50 requests for revisions.
#[tokio::test]
async fn a_link_takes_at_most_fifty_revision_requests() {
    let (router, db) = app().await;
    wipe(&db, &["cap-ann"]).await;
    sqlx::query("DELETE FROM quewd_share_link WHERE owner_id = $1")
        .bind(uid("cap-ann"))
        .execute(&db)
        .await
        .unwrap();
    link(
        &db,
        "cap-ann",
        "file",
        "cap1",
        json!({"name": "cap.mp4", "bucket": "media", "key": "cap/cap.mp4"}),
    )
    .await;
    let (_, made) = call(
        &router,
        "POST",
        "/quewd/review-shares",
        Some("cap-ann"),
        Some(json!({"fileId": "cap1"})),
    )
    .await;
    let token = made["token"].as_str().unwrap().to_owned();
    let path = format!("/quewd/share/{token}/revisions");
    for round in 0..50 {
        let note = format!("change {round}");
        let status = call(
            &router,
            "POST",
            &path,
            None,
            Some(json!({"name": "Dana", "note": note})),
        )
        .await
        .0;
        assert_eq!(status, StatusCode::NO_CONTENT, "round {round}");
    }
    let refused = call(
        &router,
        "POST",
        &path,
        None,
        Some(json!({"name": "Dana", "note": "one more"})),
    )
    .await
    .0;
    assert_eq!(refused, StatusCode::BAD_REQUEST);
    let (_, page) = call(&router, "GET", &format!("/quewd/share/{token}"), None, None).await;
    assert_eq!(page["guest"]["revisionRounds"], 50);
    assert_eq!(page["guest"]["revisions"]["note"], "change 49");
    // The page's playback link works for 15 minutes; the page renews it.
    let playback = page["files"][0]["url"].as_str().unwrap();
    assert!(playback.contains("X-Amz-Expires=900"), "{playback}");
}

/// Not a check: serves the real routes over this test database for the
/// browser run of the client-link flow (`review-link.browser.e2e.ts`).
/// `REVIEW_SERVE_PORT=8897 cargo test ... --test review serve_for_browser -- --ignored`
/// The bearer token is the person's name; one owner file is linked.
#[tokio::test]
#[ignore = "serves until stopped; run by hand for the browser test"]
async fn serve_for_browser() {
    #[expect(clippy::disallowed_methods, reason = "set by the person running it")]
    let port = std::env::var("REVIEW_SERVE_PORT").expect("set REVIEW_SERVE_PORT");
    let (router, db) = app().await;
    wipe(&db, &["br-owner"]).await;
    sqlx::query("DELETE FROM quewd_share_link WHERE owner_id = $1")
        .bind(uid("br-owner"))
        .execute(&db)
        .await
        .unwrap();
    link(
        &db,
        "br-owner",
        "file",
        "cmxreviewfile0000000000001",
        json!({"name": "Spring promo v1.webm", "mime": "video/webm", "bucket": "media", "key": "clips/spring-promo.webm"}),
    )
    .await;
    let listener = tokio::net::TcpListener::bind(format!("127.0.0.1:{port}"))
        .await
        .unwrap();
    axum::serve(listener, router).await.unwrap();
}
