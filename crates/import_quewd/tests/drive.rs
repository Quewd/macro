//! Drive routes over imported files: search, rename and move, new folders.
//! Edits are the person's own and outlive the next sync.
//! `QUEWD_TEST_DATABASE_URL=... cargo test -p import_quewd --features "axum mcp-test" --test drive`
#![cfg(all(feature = "axum", feature = "mcp-test"))]
use async_trait::async_trait;
use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::{Request, StatusCode};
use connectors::fake::{FakeConnection, FakeConnectors};
use import_quewd::ids::{effective as ids_effective, foreign_id, link_id};
use import_quewd::inbound::{QuewdRouterState, quewd_router};
use import_quewd::pg::PgLinkStore;
use import_quewd::{QuewdReader, QuewdSource, SourceError, sync_once};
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

async fn edit(router: &Router, who: &str, changes: Value) -> (StatusCode, Value) {
    call(
        router,
        "POST",
        "/quewd/items/edit",
        Some(who),
        Some(json!({ "changes": changes })),
    )
    .await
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

async fn row(db: &sqlx::PgPool, who: &str, kind: &str, id: &str) -> Value {
    sqlx::query_scalar("SELECT metadata FROM foreign_entity WHERE id = $1")
        .bind(link_id(&uid(who), kind, id))
        .fetch_one(db)
        .await
        .unwrap()
}

fn names(v: &Value, key: &str) -> Vec<String> {
    v[key]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| {
            i["metadata"]["name"]
                .as_str()
                .unwrap_or_default()
                .to_owned()
        })
        .collect()
}

/// quewd.com as the sync reads it: one folder, one file in it.
#[derive(Clone)]
struct Upstream;
#[async_trait]
impl QuewdSource for Upstream {
    async fn call(&self, tool: &str, _: Value) -> Result<Value, SourceError> {
        Ok(match tool {
            "list_brands" | "list_projects" | "list_tasks" => json!([]),
            "list_library_folders" => json!({"folders": [
                {"name": "Clients", "folderId": "dr-clients", "path": "Clients", "fileCount": 1, "parentId": null}
            ]}),
            "list_library_files" => json!({"items": [
                {"id": "dr-clip", "name": "clip.mp4", "mime": "video/mp4", "size": 10, "folderId": "dr-clients"}
            ], "totalCount": 1, "offset": 0, "nextOffset": null}),
            _ => return Err(SourceError::Other),
        })
    }
}

/// The one thing that must not break: a rename made in the app is still
/// there after quewd.com is read again, and so is a folder made in the app.
#[tokio::test]
async fn a_rename_survives_the_next_sync() {
    let (router, db) = app().await;
    clear(&db, &["dr-ann"]).await;
    let store = PgLinkStore::new(db.clone());
    let reader = QuewdReader::new(Upstream);
    sync_once(&reader, &store, &uid("dr-ann")).await.unwrap();

    let (status, body) = edit(
        &router,
        "dr-ann",
        json!([{"quewdId": "dr-clip", "name": "Final cut.mp4"}]),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(names(&body, "items"), ["Final cut.mp4"]);
    let (status, folder) = call(
        &router,
        "POST",
        "/quewd/folders",
        Some("dr-ann"),
        Some(json!({"name": "Drafts", "parentFolderId": "dr-clients"})),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{folder}");
    assert_eq!(folder["metadata"]["path"], "Clients/Drafts");

    let again = sync_once(&reader, &store, &uid("dr-ann")).await.unwrap();
    assert_eq!(again.removed, 0);
    let (_, files) = get(&router, "/quewd/items?kind=file", "dr-ann").await;
    assert_eq!(names(&files, "items"), ["Final cut.mp4"]);
    let (_, folders) = get(&router, "/quewd/items?kind=folder", "dr-ann").await;
    let mut listed = names(&folders, "items");
    listed.sort();
    assert_eq!(listed, ["Clients", "Drafts"]);
}

/// Another person's file or folder is a 404 and nothing changes, even when
/// the same request also names the caller's own file.
#[tokio::test]
async fn nobody_else_can_rename_move_or_find_your_files() {
    let (router, db) = app().await;
    clear(&db, &["dr-ann", "dr-bob"]).await;
    link(
        &db,
        "dr-ann",
        "folder",
        "a-f",
        json!({"name": "Ann folder", "path": "Ann folder"}),
    )
    .await;
    link(
        &db,
        "dr-ann",
        "file",
        "a-1",
        json!({"name": "secret.mp4", "folderId": "a-f"}),
    )
    .await;
    link(
        &db,
        "dr-bob",
        "folder",
        "b-f",
        json!({"name": "Bob folder", "path": "Bob folder"}),
    )
    .await;
    link(
        &db,
        "dr-bob",
        "file",
        "b-1",
        json!({"name": "mine.mp4", "folderId": "b-f"}),
    )
    .await;

    let (status, _) = edit(
        &router,
        "dr-bob",
        json!([{"quewdId": "a-1", "name": "taken.mp4"}]),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = edit(
        &router,
        "dr-bob",
        json!([
            {"quewdId": "b-1", "name": "renamed.mp4"}, {"quewdId": "a-1", "name": "taken.mp4"}
        ]),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = edit(
        &router,
        "dr-bob",
        json!([{"quewdId": "b-1", "folderId": "a-f"}]),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::NOT_FOUND,
        "a folder of someone else is not a place to move to"
    );
    assert_eq!(
        row(&db, "dr-ann", "file", "a-1").await,
        json!({"name": "secret.mp4", "folderId": "a-f"})
    );
    assert_eq!(
        row(&db, "dr-bob", "file", "b-1").await,
        json!({"name": "mine.mp4", "folderId": "b-f"})
    );

    let (status, _) = call(
        &router,
        "POST",
        "/quewd/folders",
        Some("dr-bob"),
        Some(json!({"name": "Inside", "parentFolderId": "a-f"})),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (_, found) = get(&router, "/quewd/search?q=secret", "dr-bob").await;
    assert_eq!(found["results"], json!([]));
    let (status, _) = call(&router, "GET", "/quewd/search?q=secret", None, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _) = call(
        &router,
        "POST",
        "/quewd/items/edit",
        None,
        Some(json!({"changes": []})),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

/// A moved file is listed in its new folder; a moved folder takes what is
/// inside with it; undo (the old values sent back) leaves the rows as synced.
#[tokio::test]
async fn moves_carry_their_contents_and_undo_cleanly() {
    let (router, db) = app().await;
    clear(&db, &["dr-cat"]).await;
    link(
        &db,
        "dr-cat",
        "folder",
        "c-clients",
        json!({"name": "Clients", "path": "Clients"}),
    )
    .await;
    link(
        &db,
        "dr-cat",
        "folder",
        "c-sub",
        json!({"name": "Sub", "path": "Clients/Sub"}),
    )
    .await;
    link(
        &db,
        "dr-cat",
        "folder",
        "c-deep",
        json!({"name": "Deep", "path": "Clients/Sub/Deep"}),
    )
    .await;
    link(
        &db,
        "dr-cat",
        "folder",
        "c-subway",
        json!({"name": "Subway", "path": "Clients/Subway"}),
    )
    .await;
    link(
        &db,
        "dr-cat",
        "folder",
        "c-archive",
        json!({"name": "Archive", "path": "Archive"}),
    )
    .await;
    link(
        &db,
        "dr-cat",
        "file",
        "c-1",
        json!({"name": "one.mp4", "folderId": "c-sub"}),
    )
    .await;

    let (status, _) = edit(
        &router,
        "dr-cat",
        json!([{"quewdId": "c-1", "folderId": "c-archive"}]),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, archive) = get(
        &router,
        "/quewd/items?kind=file&folderId=c-archive",
        "dr-cat",
    )
    .await;
    assert_eq!(names(&archive, "items"), ["one.mp4"]);
    let (_, sub) = get(&router, "/quewd/items?kind=file&folderId=c-sub", "dr-cat").await;
    assert_eq!(sub["items"], json!([]));
    let (status, _) = edit(
        &router,
        "dr-cat",
        json!([{"quewdId": "c-1", "folderId": "c-sub"}]),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        row(&db, "dr-cat", "file", "c-1").await.get("local"),
        None,
        "undo leaves no edit behind"
    );

    let (status, body) = edit(
        &router,
        "dr-cat",
        json!([{"quewdId": "c-sub", "path": "Archive/Sub"}]),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["descendants"], 1, "Deep moves along; Subway does not");
    // one.mp4 follows by its folder, not by a path of its own.
    let (_, inside) = get(&router, "/quewd/items?kind=file&folderId=c-sub", "dr-cat").await;
    assert_eq!(names(&inside, "items"), ["one.mp4"]);
    let (_, folders) = get(&router, "/quewd/items?kind=folder", "dr-cat").await;
    let paths: Vec<&str> = folders["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["metadata"]["path"].as_str().unwrap())
        .collect();
    assert!(
        paths.contains(&"Archive/Sub/Deep") && paths.contains(&"Clients/Subway"),
        "{paths:?}"
    );
    let (status, _) = edit(
        &router,
        "dr-cat",
        json!([{"quewdId": "c-sub", "path": "Clients/Sub"}]),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        row(&db, "dr-cat", "folder", "c-deep").await.get("local"),
        None
    );

    // A folder renamed by name alone: its path and everything inside follow.
    let (status, body) = edit(
        &router,
        "dr-cat",
        json!([{"quewdId": "c-sub", "name": "Renamed"}]),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["items"][0]["metadata"]["path"], "Clients/Renamed");
    assert_eq!(body["descendants"], 1);
    assert_eq!(
        ids_effective(&row(&db, "dr-cat", "folder", "c-deep").await)["path"],
        "Clients/Renamed/Deep"
    );
    let (status, _) = edit(
        &router,
        "dr-cat",
        json!([{"quewdId": "c-sub", "name": "Sub"}]),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        row(&db, "dr-cat", "folder", "c-sub").await.get("local"),
        None
    );
    assert_eq!(
        row(&db, "dr-cat", "folder", "c-deep").await.get("local"),
        None
    );

    let (status, _) = edit(
        &router,
        "dr-cat",
        json!([{"quewdId": "c-clients", "path": "Clients/Sub/Clients"}]),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "a folder cannot go inside itself"
    );
    let (status, _) = edit(
        &router,
        "dr-cat",
        json!([{"quewdId": "c-1", "name": "a/b"}]),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = edit(&router, "dr-cat", json!([{"quewdId": "c-1", "name": "  "}])).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

/// Folders and videos come before frames and json; the type filter follows
/// the web (`.ts` is code); two letters work; pages do not overlap.
#[tokio::test]
async fn search_finds_folders_first_and_filters_by_type() {
    let (router, db) = app().await;
    clear(&db, &["dr-dee"]).await;
    let path = "Clients/davidhuston";
    link(
        &db,
        "dr-dee",
        "folder",
        "d-f",
        json!({"name": "davidhuston", "path": path}),
    )
    .await;
    for (id, name) in [
        ("d-frame", "frame-0001.png"),
        ("d-json", "davidhuston.json"),
        ("d-ts", "davidhuston notes.ts"),
        ("d-png", "davidhuston.png"),
        ("d-mp4", "davidhuston intro.mp4"),
        ("d-other", "brief.pdf"),
    ] {
        link(
            &db,
            "dr-dee",
            "file",
            id,
            json!({"name": name, "folderId": "d-f"}),
        )
        .await;
    }
    link(
        &db,
        "dr-dee",
        "file",
        "d-elsewhere",
        json!({"name": "unrelated.mp4"}),
    )
    .await;

    let (status, all) = get(&router, "/quewd/search?q=DavidHuston", "dr-dee").await;
    assert_eq!(status, StatusCode::OK, "{all}");
    let found = names(&all, "results");
    assert_eq!(
        found.first().map(String::as_str),
        Some("davidhuston"),
        "{found:?}"
    );
    assert_eq!(all["results"][0]["kind"], "folder");
    // Synced files carry no path: a file is found by its own name, and
    // json sinks to the bottom.
    assert_eq!(
        found.last().map(String::as_str),
        Some("davidhuston.json"),
        "{found:?}"
    );
    assert!(!found.contains(&"frame-0001.png".to_string()), "{found:?}");
    // Decided: a folder's name finds the folder, not every file inside it
    // (one click opens it), as in Drive. brief.pdf sits in davidhuston.
    assert!(!found.contains(&"brief.pdf".to_string()), "{found:?}");
    assert!(!found.contains(&"unrelated.mp4".to_string()));
    let file = all["results"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["metadata"]["name"] == "davidhuston intro.mp4")
        .unwrap();
    assert_eq!(file["path"], path);

    let (_, videos) = get(&router, "/quewd/search?q=davidhuston&type=video", "dr-dee").await;
    assert_eq!(names(&videos, "results"), ["davidhuston intro.mp4"]);
    let (_, docs) = get(
        &router,
        "/quewd/search?q=davidhuston&type=document",
        "dr-dee",
    )
    .await;
    assert!(names(&docs, "results").contains(&"davidhuston notes.ts".to_string()));
    let (_, folders) = get(&router, "/quewd/search?q=davidhuston&type=folder", "dr-dee").await;
    assert_eq!(names(&folders, "results"), ["davidhuston"]);

    // One or two letters: the start of a word in the name (not the folder path).
    let (_, two) = get(&router, "/quewd/search?q=da", "dr-dee").await;
    let two = names(&two, "results");
    assert_eq!(two.len(), 5, "{two:?}");
    assert!(!two.contains(&"frame-0001.png".to_string()));
    let (_, mid) = get(&router, "/quewd/search?q=no", "dr-dee").await;
    assert_eq!(names(&mid, "results"), ["davidhuston notes.ts"]);
    let (_, words) = get(&router, "/quewd/search?q=intro%20david", "dr-dee").await;
    assert_eq!(names(&words, "results"), ["davidhuston intro.mp4"]);

    let (_, first) = get(&router, "/quewd/search?q=davidhuston&limit=2", "dr-dee").await;
    assert_eq!(first["nextCursor"], "2");
    let (_, second) = get(
        &router,
        "/quewd/search?q=davidhuston&limit=2&cursor=2",
        "dr-dee",
    )
    .await;
    assert_eq!(
        [names(&first, "results"), names(&second, "results")].concat(),
        found[..4]
    );

    // A rename is searched by its new name.
    edit(
        &router,
        "dr-dee",
        json!([{"quewdId": "d-other", "name": "davidhuston brief.pdf"}]),
    )
    .await;
    let (_, renamed) = get(&router, "/quewd/search?q=brief", "dr-dee").await;
    assert_eq!(names(&renamed, "results"), ["davidhuston brief.pdf"]);
    let (status, _) = get(&router, "/quewd/search?q=x&type=movie", "dr-dee").await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // A folder whose name holds the word comes before a file named exactly
    // the word: "huston" opens the client folder first, as Drive does.
    link(
        &db,
        "dr-dee",
        "file",
        "d-exact",
        json!({"name": "huston.mp4", "folderId": "d-f"}),
    )
    .await;
    let (_, part) = get(&router, "/quewd/search?q=huston", "dr-dee").await;
    assert_eq!(names(&part, "results")[0], "davidhuston", "{part}");
}

/// Two folders never share a place: a move, rename or new folder that would
/// land on another folder changes nothing, so Undo can never sweep up a
/// folder nobody touched.
#[tokio::test]
async fn a_folder_never_lands_on_another() {
    let (router, db) = app().await;
    clear(&db, &["dr-eve"]).await;
    for (id, name, path) in [
        ("e-a", "A", "A"),
        ("e-ax", "X", "A/X"),
        ("e-b", "B", "B"),
        ("e-bx", "X", "B/X"),
        ("e-y", "Y", "B/Y"),
    ] {
        link(
            &db,
            "dr-eve",
            "folder",
            id,
            json!({"name": name, "path": path}),
        )
        .await;
    }
    link(
        &db,
        "dr-eve",
        "file",
        "e-in-bx",
        json!({"name": "keep.mp4", "folderId": "e-bx"}),
    )
    .await;
    let before_bx = row(&db, "dr-eve", "folder", "e-bx").await;

    let (status, body) = edit(
        &router,
        "dr-eve",
        json!([{"quewdId": "e-ax", "path": "B/X"}]),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    let (status, _) = edit(&router, "dr-eve", json!([{"quewdId": "e-y", "name": "X"}])).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = edit(
        &router,
        "dr-eve",
        json!([{"quewdId": "e-ax", "path": "C"}, {"quewdId": "e-y", "path": "C"}]),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = call(
        &router,
        "POST",
        "/quewd/folders",
        Some("dr-eve"),
        Some(json!({"name": "X", "parentFolderId": "e-b"})),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);

    assert_eq!(row(&db, "dr-eve", "folder", "e-bx").await, before_bx);
    assert!(
        row(&db, "dr-eve", "folder", "e-ax")
            .await
            .get("local")
            .is_none()
    );
    assert!(
        row(&db, "dr-eve", "file", "e-in-bx")
            .await
            .get("local")
            .is_none()
    );

    // A free place still works, and so does its Undo.
    let (status, body) = edit(
        &router,
        "dr-eve",
        json!([{"quewdId": "e-ax", "path": "B/Z"}]),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (status, body) = edit(
        &router,
        "dr-eve",
        json!([{"quewdId": "e-ax", "path": "A/X"}]),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(row(&db, "dr-eve", "folder", "e-bx").await, before_bx);

    // Two New folders with one name at the same moment: one is made.
    let make = || {
        call(
            &router,
            "POST",
            "/quewd/folders",
            Some("dr-eve"),
            Some(json!({"name": "Twin"})),
        )
    };
    let ((a, _), (b, _)) = tokio::join!(make(), make());
    let mut got = [a, b];
    got.sort();
    assert_eq!(got, [StatusCode::OK, StatusCode::CONFLICT]);
}

/// A sync writes what it read before an edit or an Undo landed: the row's
/// edits as they are now win, never the copy the sync read.
#[tokio::test]
async fn a_sync_never_brings_back_an_old_edit() {
    use import_quewd::sync::{LinkRow, LinkStore};
    let (_, db) = app().await;
    clear(&db, &["dr-fay"]).await;
    let owner = uid("dr-fay");
    link(
        &db,
        "dr-fay",
        "file",
        "f-1",
        json!({"name": "a.mp4", "local": {"name": "Now.mp4"}}),
    )
    .await;
    link(&db, "dr-fay", "file", "f-2", json!({"name": "b.mp4"})).await;
    let store = PgLinkStore::new(db.clone());
    let stale = |id: &str, name: &str| LinkRow {
        id: link_id(&owner, "file", id),
        source: "quewd".into(),
        foreign_id: foreign_id("file", id),
        owner: owner.clone(),
        metadata: json!({"name": name, "local": {"name": "Stale.mp4"}}),
    };
    store
        .apply(
            &owner,
            vec![stale("f-1", "a2.mp4"), stale("f-2", "b2.mp4")],
            vec![],
        )
        .await
        .unwrap();
    let one = row(&db, "dr-fay", "file", "f-1").await;
    assert_eq!(one["name"], "a2.mp4");
    assert_eq!(one["local"]["name"], "Now.mp4");
    let two = row(&db, "dr-fay", "file", "f-2").await;
    assert_eq!(two["name"], "b2.mp4");
    assert!(two.get("local").is_none(), "{two}");
}

/// Library size: 115,000 files and 25,000 folders for one person, plus
/// another person's 30,000 rows. Prints EXPLAIN ANALYZE and wall time per
/// query (rare word, words matching thousands, two letters, two words).
/// `cargo test ... --test drive -- --ignored --nocapture explain_search`
#[tokio::test]
#[ignore = "seeds 170,000 rows; run for the size proof"]
async fn explain_search_at_library_size() {
    let (_, db) = app().await;
    let (me, other) = (uid("dr-size"), uid("dr-size-other"));
    sqlx::query("DELETE FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id = ANY($1)")
        .bind(vec![me.clone(), other.clone()]).execute(&db).await.unwrap();
    let folder_name = "CASE WHEN i = 1 THEN 'davidhuston' ELSE 'Folder ' || i END";
    sqlx::query(&format!(
        "INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) \
         SELECT gen_random_uuid(), 'folder:s-f' || i, 'quewd', jsonb_build_object('name', {folder_name}, \
           'path', 'Clients/client' || (i % 1027) || '/' || {folder_name}, 'fileCount', 5), $1, 'user' \
         FROM generate_series(1, 25000) i"))
        .bind(&me).execute(&db).await.unwrap();
    let files = "INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) \
         SELECT gen_random_uuid(), 'file:s-' || $2 || i, 'quewd', jsonb_build_object( \
           'name', CASE WHEN i % 10 < 4 THEN 'frame-' || i || '.png' WHEN i % 10 = 4 THEN 'data-' || i || '.json' \
                        WHEN i % 10 < 8 THEN 'Clip ' || i || '.mp4' WHEN i % 10 = 8 THEN 'Photo ' || i || '.jpg' ELSE 'Notes ' || i || '.pdf' END, \
           'folderId', 's-f' || (1 + i % 25000), \
           'size', i, 'type', 'video'), $1, 'user' \
         FROM generate_series(1, $3) i";
    sqlx::query(files)
        .bind(&me)
        .bind("m")
        .bind(115_000_i32)
        .execute(&db)
        .await
        .unwrap();
    sqlx::query(files)
        .bind(&other)
        .bind("o")
        .bind(30_000_i32)
        .execute(&db)
        .await
        .unwrap();
    sqlx::query("ANALYZE foreign_entity")
        .execute(&db)
        .await
        .unwrap();

    for (q, kind) in [
        ("davidhuston", None),
        ("clip", None),
        ("frame", None),
        ("cl", None),
        ("da", None),
        ("clip 123", None),
        ("folder 12", None),
        ("folder", None),
        ("clip", Some("video")),
        ("zzzz", None),
    ] {
        let words = import_quewd::drive::words(q);
        let plan: Vec<String> = import_quewd::drive::search_sql_with(
            "EXPLAIN (ANALYZE, BUFFERS) ",
            &me,
            &words,
            kind,
            50,
            0,
        )
        .build_query_scalar()
        .persistent(false)
        .fetch_all(&db)
        .await
        .unwrap();
        let mut best = std::time::Duration::MAX;
        let mut count = 0;
        for _ in 0..3 {
            let started = std::time::Instant::now();
            let rows: Vec<(String, Value, String)> =
                import_quewd::drive::search_sql(&me, &words, kind, 50, 0)
                    .build_query_as()
                    .persistent(false)
                    .fetch_all(&db)
                    .await
                    .unwrap();
            best = best.min(started.elapsed());
            count = rows.len();
        }
        let first: Vec<String> = import_quewd::drive::search_sql(&me, &words, kind, 50, 0)
            .build_query_as::<(String, Value, String)>()
            .persistent(false)
            .fetch_all(&db)
            .await
            .unwrap()
            .into_iter()
            .take(3)
            .map(|(fid, m, cat)| format!("{fid} {} ({cat})", m["name"]))
            .collect();
        if q == "davidhuston" {
            assert!(first[0].starts_with("folder:s-f1 "), "{first:?}");
        }
        println!(
            "\n=== q={q:?} type={kind:?}: first page {count} rows, best of 3 {:.1} ms; top: {first:?}",
            best.as_secs_f64() * 1000.0
        );
        for line in plan
            .iter()
            .filter(|l| {
                l.contains("Scan")
                    || l.contains("Execution Time")
                    || l.contains("Planning Time")
                    || l.contains("Sort Method")
                    || l.contains("rows=")
            })
            .take(14)
        {
            println!("{line}");
        }
        // "folder" is in every one of the 140,000 paths: every row is a match
        // and is ranked. Printed as the worst case, not held to 300 ms.
        if q != "folder" {
            assert!(best.as_millis() < 300, "{q}: first page took {best:?}");
        }
    }
    sqlx::query("DELETE FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id = ANY($1)")
        .bind(vec![me, other]).execute(&db).await.unwrap();
}

/// Undo of New folder hides the empty folder; nothing is deleted. Only an
/// empty folder made in the app can be hidden, and a hidden folder frees its
/// place.
#[tokio::test]
async fn undo_of_new_folder_hides_it_and_deletes_nothing() {
    let (router, db) = app().await;
    clear(&db, &["dr-gus"]).await;
    link(
        &db,
        "dr-gus",
        "folder",
        "g-synced",
        json!({"name": "Synced", "path": "Synced"}),
    )
    .await;
    let new_folder = |name: &'static str| {
        let router = router.clone();
        async move {
            call(
                &router,
                "POST",
                "/quewd/folders",
                Some("dr-gus"),
                Some(json!({"name": name})),
            )
            .await
        }
    };
    let (status, raw) = new_folder("Raw").await;
    assert_eq!(status, StatusCode::OK, "{raw}");
    let raw_id = raw["quewdId"].as_str().unwrap().to_owned();

    let (status, body) = edit(
        &router,
        "dr-gus",
        json!([{"quewdId": raw_id, "hidden": true}]),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (_, folders) = get(&router, "/quewd/items?kind=folder", "dr-gus").await;
    assert_eq!(names(&folders, "items"), ["Synced"]);
    let (_, found) = get(&router, "/quewd/search?q=raw", "dr-gus").await;
    assert!(names(&found, "results").is_empty(), "{found}");
    let kept: i64 =
        sqlx::query_scalar("SELECT count(*) FROM foreign_entity WHERE stored_for_id = $1")
            .bind(uid("dr-gus"))
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(kept, 2, "the hidden folder is still stored");

    // Its place is free again; showing the old one now would share it.
    let (status, again) = new_folder("Raw").await;
    assert_eq!(status, StatusCode::OK, "{again}");
    let (status, _) = edit(
        &router,
        "dr-gus",
        json!([{"quewdId": raw_id, "hidden": false}]),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);

    // A hidden folder takes nothing: no file moves in, no folder is made in it.
    link(
        &db,
        "dr-gus",
        "file",
        "g-loose",
        json!({"name": "loose.mp4", "folderId": "g-synced"}),
    )
    .await;
    let (status, _) = edit(
        &router,
        "dr-gus",
        json!([{"quewdId": "g-loose", "folderId": raw_id}]),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = call(
        &router,
        "POST",
        "/quewd/folders",
        Some("dr-gus"),
        Some(json!({"name": "Inside", "parentFolderId": raw_id})),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // Not empty, or not made in the app: refused, nothing changes.
    let full_id = again["quewdId"].as_str().unwrap().to_owned();
    link(
        &db,
        "dr-gus",
        "file",
        "g-clip",
        json!({"name": "clip.mp4", "folderId": full_id}),
    )
    .await;
    let (status, _) = edit(
        &router,
        "dr-gus",
        json!([{"quewdId": full_id, "hidden": true}]),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = edit(
        &router,
        "dr-gus",
        json!([{"quewdId": "g-synced", "hidden": true}]),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (_, folders) = get(&router, "/quewd/items?kind=folder", "dr-gus").await;
    let mut listed = names(&folders, "items");
    listed.sort();
    assert_eq!(listed, ["Raw", "Synced"]);
}

fn ids_of(v: &Value, key: &str) -> Vec<String> {
    let mut out: Vec<String> = v[key]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["quewdId"].as_str().unwrap_or_default().to_owned())
        .collect();
    out.sort();
    out
}

/// Star marks a row for its owner only; Trash hides a folder with what is in
/// it and Restore brings all of it back. Nothing is deleted either way.
#[tokio::test]
async fn star_and_trash_hide_and_restore_without_deleting() {
    let (router, db) = app().await;
    clear(&db, &["sh-ann", "sh-bob"]).await;
    link(&db, "sh-ann", "folder", "sf1", json!({"name": "Brand", "path": "Brand"})).await;
    link(&db, "sh-ann", "folder", "sf2", json!({"name": "Raw", "path": "Brand/Raw"})).await;
    link(&db, "sh-ann", "file", "sa", json!({"name": "a.mp4", "type": "video", "folderId": "sf1"})).await;
    link(&db, "sh-ann", "file", "sb", json!({"name": "b.mp4", "type": "video", "folderId": "sf2"})).await;
    link(&db, "sh-ann", "file", "sc", json!({"name": "c.mp4", "type": "video", "folderId": "sf1"})).await;

    // Star: listed for Ann, invisible to Bob, and it is only a mark.
    let (status, _) = edit(&router, "sh-ann", json!([{"quewdId": "sc", "starred": true}, {"quewdId": "sf1", "starred": true}])).await;
    assert_eq!(status, StatusCode::OK);
    let (_, starred) = get(&router, "/quewd/starred", "sh-ann").await;
    assert_eq!(ids_of(&starred, "items"), ["sc", "sf1"]);
    let (_, none) = get(&router, "/quewd/starred", "sh-bob").await;
    assert!(ids_of(&none, "items").is_empty());
    let (status, _) = edit(&router, "sh-bob", json!([{"quewdId": "sc", "starred": true}])).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // Items carry a date: the import's own, when the source gave none.
    let (_, files) = get(&router, "/quewd/items?kind=file", "sh-ann").await;
    assert!(files["items"][0]["metadata"]["importedAt"].is_string());

    // Trash the folder: it and everything under it leave every list.
    let (status, body) = edit(&router, "sh-ann", json!([{"quewdId": "sf1", "trashed": true}])).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["descendants"], 4);
    let (_, shown) = get(&router, "/quewd/items?kind=file", "sh-ann").await;
    assert!(ids_of(&shown, "items").is_empty());
    let (_, shown) = get(&router, "/quewd/items?kind=folder", "sh-ann").await;
    assert!(ids_of(&shown, "items").is_empty());
    let (_, found) = get(&router, "/quewd/search?q=a.mp4", "sh-ann").await;
    assert!(found["results"].as_array().unwrap().is_empty());
    let (_, starred) = get(&router, "/quewd/starred", "sh-ann").await;
    assert!(ids_of(&starred, "items").is_empty());
    // Trash lists what was chosen, not what came along; every row is still there.
    let (_, trash) = get(&router, "/quewd/trash", "sh-ann").await;
    assert_eq!(ids_of(&trash, "items"), ["sf1"]);
    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id = $1")
        .bind(uid("sh-ann"))
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(rows, 5);

    // Restore: all of it is back, with its star.
    let (status, _) = edit(&router, "sh-ann", json!([{"quewdId": "sf1", "trashed": false}])).await;
    assert_eq!(status, StatusCode::OK);
    let (_, shown) = get(&router, "/quewd/items?kind=file", "sh-ann").await;
    assert_eq!(ids_of(&shown, "items"), ["sa", "sb", "sc"]);
    let (_, trash) = get(&router, "/quewd/trash", "sh-ann").await;
    assert!(ids_of(&trash, "items").is_empty());
    let (_, starred) = get(&router, "/quewd/starred", "sh-ann").await;
    assert_eq!(ids_of(&starred, "items"), ["sc", "sf1"]);

    // Unstar.
    edit(&router, "sh-ann", json!([{"quewdId": "sc", "starred": false}])).await;
    let (_, starred) = get(&router, "/quewd/starred", "sh-ann").await;
    assert_eq!(ids_of(&starred, "items"), ["sf1"]);
}

/// A folder link opens the files in it and below; only the owner makes one.
#[tokio::test]
async fn a_folder_share_link_carries_its_files() {
    let (router, db) = app().await;
    clear(&db, &["sh2-ann", "sh2-bob"]).await;
    link(&db, "sh2-ann", "folder", "tf1", json!({"name": "Brand", "path": "Brand"})).await;
    link(&db, "sh2-ann", "folder", "tf2", json!({"name": "Raw", "path": "Brand/Raw"})).await;
    link(&db, "sh2-ann", "file", "ta", json!({"name": "a.mp4", "type": "video", "folderId": "tf1"})).await;
    link(&db, "sh2-ann", "file", "tb", json!({"name": "b.mp4", "type": "video", "folderId": "tf2"})).await;
    link(&db, "sh2-ann", "folder", "te", json!({"name": "Empty", "path": "Empty"})).await;

    let (status, body) = call(&router, "POST", "/quewd/review-shares", Some("sh2-ann"), Some(json!({"folderId": "tf1"}))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["fileCount"], 2);
    assert_eq!(body["truncated"], false);
    assert!(body["token"].as_str().unwrap().len() >= 32);
    let scope: String = sqlx::query_scalar("SELECT scope FROM quewd_share_link WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 1")
        .bind(uid("sh2-ann"))
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(scope, "folder");

    let (status, _) = call(&router, "POST", "/quewd/review-shares", Some("sh2-bob"), Some(json!({"folderId": "tf1"}))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = call(&router, "POST", "/quewd/review-shares", Some("sh2-ann"), Some(json!({"folderId": "te"}))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // No R2 here: a zip is refused, not half-made.
    let (status, _) = get(&router, "/quewd/folder-zip?folderId=tf1", "sh2-ann").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = get(&router, "/quewd/folder-zip?folderId=tf1", "sh2-bob").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

/// A refresh from quewd.com keeps what the cutover load recorded: where the
/// bytes are and the source's own creation date.
#[tokio::test]
async fn a_sync_keeps_what_the_load_recorded() {
    let (_router, db) = app().await;
    clear(&db, &["dr-kay"]).await;
    let store = PgLinkStore::new(db.clone());
    let reader = QuewdReader::new(Upstream);
    sync_once(&reader, &store, &uid("dr-kay")).await.unwrap();
    sqlx::query("UPDATE foreign_entity SET metadata = metadata || '{\"bucket\":\"b\",\"key\":\"k\",\"createdAt\":\"2026-10-05T12:00:00.000Z\"}' WHERE id = $1")
        .bind(link_id(&uid("dr-kay"), "file", "dr-clip"))
        .execute(&db)
        .await
        .unwrap();
    sync_once(&reader, &store, &uid("dr-kay")).await.unwrap();
    let m = row(&db, "dr-kay", "file", "dr-clip").await;
    assert_eq!(m["bucket"], "b");
    assert_eq!(m["key"], "k");
    assert_eq!(m["createdAt"], "2026-10-05T12:00:00.000Z");
}
