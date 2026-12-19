//! The /quewd routes: auth, scoping per person, linked-only signing.
//! `QUEWD_TEST_DATABASE_URL=... cargo test -p import_quewd --features "axum mcp-test" --test inbound`
#![cfg(all(feature = "axum", feature = "mcp-test"))]
use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::{Request, StatusCode};
use connectors::fake::{FakeConnection, FakeConnectors};
use import_quewd::ids::{foreign_id, link_id};
use import_quewd::inbound::{QuewdRouterState, quewd_router};
use import_quewd::media::MediaSigner;
use model_user::UserContext;
use quewd_authorization::{
    InternalIdentityClaims, QuewdAuthorizationError, QuewdAuthorizationService,
    QuewdAuthorizationState, ValidatedCredential,
};
use quewd_user_id::cowlike::CowLike as _;
use quewd_user_id::user_id::QuewdUserIdStr;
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

/// `r2`: the R2 settings are present (direct signing); otherwise the old
/// path through quewd.com is the fallback.
async fn app(connected: bool, r2: bool) -> (Router, sqlx::PgPool) {
    #[expect(
        clippy::disallowed_methods,
        reason = "the test runner sets the database URL"
    )]
    let url = std::env::var("QUEWD_TEST_DATABASE_URL").expect("set QUEWD_TEST_DATABASE_URL");
    let db = sqlx::PgPool::connect(&url).await.unwrap();
    let mut fake = FakeConnectors::new().with_overlay("quewd", "https://quewd.com/mcp");
    if connected {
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
        media: r2.then(signer),
    };
    (quewd_router(state), db)
}

/// Signs offline; the integration test (`tests/media.rs`) fetches real bytes.
fn signer() -> MediaSigner {
    MediaSigner::new("http://127.0.0.1:9", "test-key", "test-secret", "media")
}

async fn get(router: &Router, uri: &str, token: Option<&str>) -> (StatusCode, Value) {
    let mut req = Request::get(uri);
    if let Some(t) = token {
        req = req.header("authorization", format!("Bearer {t}"));
    }
    let res = router
        .clone()
        .oneshot(req.body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = res.status();
    let bytes = to_bytes(res.into_body(), usize::MAX).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn clear(db: &sqlx::PgPool, owners: &[String]) {
    sqlx::query!("DELETE FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id = ANY($1)", owners)
        .execute(db).await.unwrap();
}

async fn link(db: &sqlx::PgPool, who: &str, kind: &str, id: &str, meta: &str) {
    let owner = uid(who);
    sqlx::query!(
        "INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) VALUES ($1,$2,'quewd',$3::text::jsonb,$4,'user') ON CONFLICT (id) DO NOTHING",
        link_id(&owner, kind, id), foreign_id(kind, id), meta, &owner,
    ).execute(db).await.unwrap();
}

#[tokio::test]
async fn routes_refuse_strangers_and_scope_items_to_the_person() {
    let (router, db) = app(true, true).await;
    clear(&db, &[uid("ann"), uid("bob")]).await;
    link(&db, "ann", "brand", "b-ann", r#"{"name":"Ann Co"}"#).await;
    link(&db, "bob", "brand", "b-bob", r#"{"name":"Bob Co"}"#).await;

    assert_eq!(
        get(&router, "/quewd/items?kind=brand", None).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        get(&router, "/quewd/items?kind=brand", Some("invalid"))
            .await
            .0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        get(&router, "/quewd/items?kind=nonsense", Some("ann"))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );

    let (s, body) = get(&router, "/quewd/items?kind=brand", Some("ann")).await;
    assert_eq!(s, StatusCode::OK);
    let items = body["items"].as_array().unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["quewdId"], "b-ann");
    assert_eq!(items[0]["metadata"]["name"], "Ann Co");
}

/// The ids a file-list request answers with.
async fn file_ids(router: &Router, query: &str, who: &str) -> Vec<String> {
    let (s, body) = get(router, &format!("/quewd/items?kind=file{query}"), Some(who)).await;
    assert_eq!(s, StatusCode::OK);
    let items = body["items"].as_array().unwrap();
    items
        .iter()
        .map(|i| i["quewdId"].as_str().unwrap().to_owned())
        .collect()
}

#[tokio::test]
async fn files_can_be_asked_for_one_folder_at_a_time() {
    let (router, db) = app(true, true).await;
    clear(&db, &[uid("gus"), uid("hal")]).await;
    link(&db, "gus", "folder", "d1", r#"{"name":"One","path":"One"}"#).await;
    link(
        &db,
        "hal",
        "folder",
        "gone",
        r#"{"name":"Hal's","path":"Hal's"}"#,
    )
    .await;
    let full = r#"{"name":"a.mp4","type":"video","mime":"video/mp4","size":7,"folderId":"d1","projectId":"p","linked":true,"org":"o","bucket":"media","key":"k/a.mp4"}"#;
    link(&db, "gus", "file", "f-in", full).await;
    link(
        &db,
        "gus",
        "file",
        "f-none",
        r#"{"name":"b.mp4","folderId":null}"#,
    )
    .await;
    // Only someone else has a folder of this id, so for gus it is not listed.
    link(
        &db,
        "gus",
        "file",
        "f-unlisted",
        r#"{"name":"c.mp4","folderId":"gone"}"#,
    )
    .await;
    link(
        &db,
        "hal",
        "file",
        "f-hal",
        r#"{"name":"d.mp4","folderId":"d1"}"#,
    )
    .await;

    assert_eq!(
        file_ids(&router, "", "gus").await,
        ["f-in", "f-none", "f-unlisted"]
    );
    assert_eq!(file_ids(&router, "&folderId=d1", "gus").await, ["f-in"]);
    assert_eq!(
        file_ids(&router, "&loose=true", "gus").await,
        ["f-none", "f-unlisted"]
    );
    assert!(file_ids(&router, "&folderId=nope", "gus").await.is_empty());

    // The app trusts an answer to be one folder's only when it says so.
    for (place, scoped) in [("", false), ("&folderId=d1", true), ("&loose=true", true)] {
        let (_, body) = get(
            &router,
            &format!("/quewd/items?kind=file{place}"),
            Some("gus"),
        )
        .await;
        assert_eq!(body["scoped"], scoped, "{place}");
    }

    // Every field the app reads, and not where the bytes are stored.
    let (_, body) = get(&router, "/quewd/items?kind=file&folderId=d1", Some("gus")).await;
    // `importedAt` is the day the row was imported: the date a row without a
    // source date shows.
    let mut metadata = body["items"][0]["metadata"].clone();
    assert!(metadata["importedAt"].is_string());
    metadata.as_object_mut().unwrap().remove("importedAt");
    assert_eq!(
        metadata,
        serde_json::json!({"name":"a.mp4","type":"video","mime":"video/mp4","size":7,"folderId":"d1"})
    );
    // A row whose details are not an object does not take the whole list down.
    link(&db, "gus", "file", "f-odd", "7").await;
    assert_eq!(
        file_ids(&router, "&loose=true", "gus").await,
        ["f-none", "f-odd", "f-unlisted"]
    );
    // The folder filters are for files; folders themselves are always listed.
    let (_, body) = get(
        &router,
        "/quewd/items?kind=folder&folderId=x&loose=true",
        Some("gus"),
    )
    .await;
    assert_eq!(body["items"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn file_url_signs_only_files_the_person_has_linked() {
    let (router, db) = app(true, true).await;
    clear(&db, &[uid("ann"), uid("bob")]).await;
    link(
        &db,
        "bob",
        "file",
        "bobs-file",
        r#"{"name":"x.mp4","bucket":"media","key":"org/clips/bobs file.mp4"}"#,
    )
    .await;
    // Ann never linked it (it is Bob's): refused, nothing signed.
    assert_eq!(
        get(&router, "/quewd/file-url?fileId=bobs-file", Some("ann"))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        get(&router, "/quewd/file-url?fileId=missing", Some("bob"))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    // Bob linked it: a presigned GET for the row's own R2 key, signed by V2.
    let (s, body) = get(&router, "/quewd/file-url?fileId=bobs-file", Some("bob")).await;
    assert_eq!(s, StatusCode::OK);
    let url = body["url"].as_str().unwrap();
    assert!(
        url.starts_with("http://127.0.0.1:9/media/org/clips/bobs%20file.mp4?"),
        "{url}"
    );
    assert!(url.contains("X-Amz-Signature="), "{url}");
    assert!(!url.contains("quewd.com"), "{url}");
}

/// Imported files no longer ask quewd.com: no Quewd connection is needed.
#[tokio::test]
async fn file_url_signs_without_a_quewd_connection() {
    let (router, db) = app(false, true).await;
    clear(&db, &[uid("ann")]).await;
    link(
        &db,
        "ann",
        "file",
        "f1",
        r#"{"name":"a.mp4","bucket":"media","key":"k/a.mp4"}"#,
    )
    .await;
    link(&db, "ann", "file", "no-key", r#"{"name":"b.mp4"}"#).await;
    link(
        &db,
        "ann",
        "file",
        "other-bucket",
        r#"{"name":"c.mp4","bucket":"secrets","key":"c.mp4"}"#,
    )
    .await;
    assert_eq!(
        get(&router, "/quewd/file-url?fileId=f1", Some("ann"))
            .await
            .0,
        StatusCode::OK
    );
    // A bucket V2 does not serve is never signed.
    assert_eq!(
        get(&router, "/quewd/file-url?fileId=other-bucket", Some("ann"))
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    // A row with no stored key falls back to quewd.com (here: not connected).
    assert_eq!(
        get(&router, "/quewd/file-url?fileId=no-key", Some("ann"))
            .await
            .0,
        StatusCode::CONFLICT
    );
}

/// Without the R2 settings nothing breaks: file-url goes through quewd.com
/// as before (owner check first; the fake answers text, so a made call is a 502).
/// Its own person, so the R2 test's link for Bob can't race it.
#[tokio::test]
async fn without_r2_file_url_falls_back_to_quewd() {
    let (router, db) = app(true, false).await;
    clear(&db, &[uid("fay")]).await;
    link(
        &db,
        "fay",
        "file",
        "fays-file",
        r#"{"name":"x.mp4","bucket":"media","key":"org/clips/x.mp4"}"#,
    )
    .await;
    let url = "/quewd/file-url?fileId=fays-file";
    assert_eq!(
        get(&router, url, Some("carol")).await.0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        get(&router, url, Some("fay")).await.0,
        StatusCode::BAD_GATEWAY
    );
    let (router, _) = app(false, false).await;
    assert_eq!(get(&router, url, Some("fay")).await.0, StatusCode::CONFLICT);
}

async fn share(db: &sqlx::PgPool, token: &str, files: &[&str], expired: bool) {
    use sha2::{Digest, Sha256};
    let files: Vec<String> = files.iter().map(|f| f.to_string()).collect();
    sqlx::query!(
        "INSERT INTO quewd_share_link (token_sha256, scope, title, file_ids, expires_at) VALUES ($1, 'task', 'Cut', $2, CASE WHEN $3 THEN now() - interval '1 day' END) ON CONFLICT (token_sha256) DO UPDATE SET file_ids = EXCLUDED.file_ids, expires_at = EXCLUDED.expires_at",
        Sha256::digest(token.as_bytes()).to_vec(),
        &files,
        expired,
    )
    .execute(db).await.unwrap();
}

/// An old review link opens with no sign-in; unknown, expired and
/// not-imported links are a 404 (the page says the link has moved), and a
/// known file is signed through its importer's connection.
#[tokio::test]
async fn share_links_open_signed_out_and_unknown_ones_are_404() {
    let (router, db) = app(true, true).await;
    clear(&db, &[uid("ann"), uid("bob")]).await;
    link(
        &db,
        "bob",
        "file",
        "shared-cut",
        r#"{"name":"cut.mp4","mime":"video/mp4","bucket":"media","key":"cuts/cut.mp4"}"#,
    )
    .await;
    share(&db, "tok-live", &["shared-cut"], false).await;
    share(&db, "tok-old", &["shared-cut"], true).await;
    share(&db, "tok-unimported", &["never-linked"], false).await;

    assert_eq!(
        get(&router, "/quewd/share/no-such-token", None).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        get(&router, "/quewd/share/tok-old", None).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        get(&router, "/quewd/share/tok-unimported", None).await.0,
        StatusCode::NOT_FOUND
    );
    // Known and imported: signed by V2 from the stored key, no caller sign-in.
    let (s, body) = get(&router, "/quewd/share/tok-live", None).await;
    assert_eq!(s, StatusCode::OK);
    assert!(
        body["files"][0]["url"]
            .as_str()
            .unwrap()
            .starts_with("http://127.0.0.1:9/media/cuts/cut.mp4?")
    );
}

async fn owned_share(db: &sqlx::PgPool, token: &str, file: &str, owner: &str) {
    use sha2::{Digest, Sha256};
    sqlx::query(
        "INSERT INTO quewd_share_link (token_sha256, scope, title, file_ids, owner_id) VALUES ($1, 'task', 'Cut', $2, $3) \
         ON CONFLICT (token_sha256) DO UPDATE SET file_ids = EXCLUDED.file_ids, owner_id = EXCLUDED.owner_id",
    )
    .bind(Sha256::digest(token.as_bytes()).to_vec())
    .bind(vec![file.to_owned()])
    .bind(owner)
    .execute(db)
    .await
    .unwrap();
}

/// A link made in the app opens only its owner's files, and stops opening a
/// file once its owner moves it to Trash (restoring it opens it again).
#[tokio::test]
async fn an_app_link_serves_only_the_owners_untrashed_files() {
    let (router, db) = app(true, true).await;
    clear(&db, &[uid("ann"), uid("bob")]).await;
    link(&db, "bob", "file", "own-cut", r#"{"name":"cut.mp4","mime":"video/mp4","bucket":"media","key":"cuts/own.mp4"}"#).await;
    link(&db, "bob", "file", "own-trashed", r#"{"name":"old.mp4","mime":"video/mp4","bucket":"media","key":"cuts/old.mp4","local":{"trashed":true,"hidden":true}}"#).await;
    owned_share(&db, "tok-own", "own-cut", &uid("bob")).await;
    owned_share(&db, "tok-other-owner", "own-cut", &uid("ann")).await;
    owned_share(&db, "tok-trashed", "own-trashed", &uid("bob")).await;

    assert_eq!(get(&router, "/quewd/share/tok-own", None).await.0, StatusCode::OK);
    // The link's owner is not the file's owner: nothing is served.
    assert_eq!(get(&router, "/quewd/share/tok-other-owner", None).await.0, StatusCode::NOT_FOUND);
    // Trashed files are not served through an existing link.
    assert_eq!(get(&router, "/quewd/share/tok-trashed", None).await.0, StatusCode::NOT_FOUND);
    sqlx::query("UPDATE foreign_entity SET metadata = metadata #- '{local,hidden}' #- '{local,trashed}' WHERE foreign_entity_id = 'file:own-trashed'")
        .execute(&db)
        .await
        .unwrap();
    assert_eq!(get(&router, "/quewd/share/tok-trashed", None).await.0, StatusCode::OK);
}

/// Without the R2 settings a share link is signed through the importer's
/// Quewd connection, as before (the fake answers text: a clean 502).
#[tokio::test]
async fn without_r2_share_links_fall_back_to_quewd() {
    let (router, db) = app(true, false).await;
    clear(&db, &[uid("bob")]).await;
    link(
        &db,
        "bob",
        "file",
        "shared-fallback",
        r#"{"name":"cut.mp4","bucket":"media","key":"cuts/cut.mp4"}"#,
    )
    .await;
    share(&db, "tok-fallback", &["shared-fallback"], false).await;
    assert_eq!(
        get(&router, "/quewd/share/tok-fallback", None).await.0,
        StatusCode::BAD_GATEWAY
    );
    // The importer is not connected: as before, the link reads as moved (404).
    let (router, _) = app(false, false).await;
    assert_eq!(
        get(&router, "/quewd/share/tok-fallback", None).await.0,
        StatusCode::NOT_FOUND
    );
}

async fn person(db: &sqlx::PgPool, who: &str, n: u128) {
    let id = uuid::Uuid::from_u128(0x5eed_0000 + n);
    let email = format!("{who}@example.com");
    sqlx::query!(
        "INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
        id, id.to_string(), &email, format!("cus_{id}"),
    ).execute(db).await.unwrap();
    sqlx::query!(
        r#"INSERT INTO "User" (id, email, macro_user_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING"#,
        uid(who), &email, id,
    ).execute(db).await.unwrap();
}

/// A file delivered in an order opens for its buyer and seller only, signed
/// by V2 from the R2 key on the seller's (the importer's) link row; a file
/// the order never delivered, or anyone else, is a 404. Own people, so other
/// tests' link cleanup can't race it.
#[tokio::test]
async fn order_files_open_for_the_orders_parties_only() {
    let (router, db) = app(true, true).await;
    person(&db, "dan", 1).await;
    person(&db, "eve", 2).await;
    clear(&db, &[uid("dan"), uid("eve")]).await;
    link(&db, "eve", "file", "order-cut", r#"{"name":"cut.mp4","bucket":"media","key":"orders/cut.mp4"}"#).await;
    let order = uuid::Uuid::from_u128(0x0de0_0001);
    sqlx::query!("DELETE FROM marketplace_order WHERE id = $1", order).execute(&db).await.unwrap();
    sqlx::query!(
        "INSERT INTO marketplace_order (id, store_slug, listing_slug, title, package_key, package_title, amount_cents, currency, buyer_user_id, buyer_name, seller_user_id, seller_name, status, legacy_id) VALUES ($1, 'reelroom', 'spot', 'Spot', 'tier-1', 'Basic', 100, 'USD', $2, 'Dan', $3, 'Eve', 'delivered', 'inbound-test-1')",
        order, uid("dan"), uid("eve"),
    ).execute(&db).await.unwrap();
    sqlx::query!(
        r#"INSERT INTO marketplace_order_delivery (id, order_id, sequence, files) VALUES ($1, $2, 1, '[{"kind":"quewd_file","refId":"order-cut","name":"cut.mp4","linked":true}]')"#,
        uuid::Uuid::from_u128(0x0de0_0002), order,
    ).execute(&db).await.unwrap();

    let url = |file: &str| format!("/quewd/order-file-url?orderId={order}&fileId={file}");
    assert_eq!(get(&router, &url("order-cut"), None).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(get(&router, &url("order-cut"), Some("carol")).await.0, StatusCode::NOT_FOUND);
    assert_eq!(get(&router, &url("other-file"), Some("dan")).await.0, StatusCode::NOT_FOUND);
    // Dan (buyer) never linked it; both parties get a V2-signed URL.
    for who in ["dan", "eve"] {
        let (status, body) = get(&router, &url("order-cut"), Some(who)).await;
        assert_eq!(status, StatusCode::OK, "{who}");
        assert!(body["url"].as_str().unwrap().starts_with("http://127.0.0.1:9/media/orders/cut.mp4?"), "{who}");
    }
}
