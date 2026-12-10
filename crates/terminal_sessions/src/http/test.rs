use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt as _;
use tower::ServiceExt as _;

use super::*;
use crate::auth::test::{AGENT_TOKEN, PERSON_TOKEN, TEAM_BOT_TOKEN, fake_quewd, settings};

const ID: &str = "11111111-2222-4333-8444-555555555555";
const APP: &str = "http://localhost:3009";

fn home() -> tempfile::TempDir {
    let home = tempfile::tempdir().unwrap();
    let project = home.path().join(".claude/projects/-tmp-app");
    std::fs::create_dir_all(&project).unwrap();
    std::fs::write(
        project.join(format!("{ID}.jsonl")),
        concat!(
            r#"{"type":"user","cwd":"/tmp/app","entrypoint":"cli","message":{"content":"hello there"}}"#,
            "\n",
            r#"{"type":"assistant","message":{"content":[{"type":"text","text":"hi"}]}}"#,
            "\n"
        ),
    )
    .unwrap();
    home
}

fn get(uri: &str, origin: Option<&str>, token: Option<&str>) -> Request<Body> {
    let mut request = Request::get(uri).header("host", "127.0.0.1:47616");
    if let Some(origin) = origin {
        request = request.header("origin", origin);
    }
    if let Some(token) = token {
        request = request.header("authorization", format!("Bearer {token}"));
    }
    request.body(Body::empty()).unwrap()
}

async fn send(
    home: &tempfile::TempDir,
    request: Request<Body>,
) -> (StatusCode, axum::http::HeaderMap, String) {
    send_with(
        home,
        crate::hermes::Hermes::new(Arc::new(|| Err(std::io::Error::other("no hermes here")))),
        request,
    )
    .await
}

async fn send_with(
    home: &tempfile::TempDir,
    hermes: crate::hermes::Hermes,
    request: Request<Body>,
) -> (StatusCode, axum::http::HeaderMap, String) {
    let response = router(
        home.path().to_owned(),
        Arc::new(hermes),
        Arc::new(Access::new(settings(), fake_quewd(Arc::default()))),
    )
    .oneshot(request)
    .await
    .unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let body = response.into_body().collect().await.unwrap().to_bytes();
    (status, headers, String::from_utf8_lossy(&body).into_owned())
}

#[tokio::test]
async fn the_signed_in_app_lists_and_reads_sessions() {
    let home = home();
    let (status, headers, body) =
        send(&home, get("/sessions", Some(APP), Some(PERSON_TOKEN))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers["access-control-allow-origin"], APP);
    assert!(body.contains(ID) && body.contains("hello there"), "{body}");
    assert!(!body.contains(".jsonl"), "file paths stay private: {body}");

    let (status, _, body) = send(
        &home,
        get(
            &format!("/sessions/claude-code/{ID}?after=0"),
            Some("tauri://localhost"),
            Some(PERSON_TOKEN),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        body.contains(r#""kind":"assistant""#) && body.contains("nextOffset"),
        "{body}"
    );
}

#[tokio::test]
async fn quewd_agents_and_bots_get_everything_too() {
    let home = home();
    for token in [AGENT_TOKEN, TEAM_BOT_TOKEN] {
        let (status, _, body) = send(&home, get("/sessions", Some(APP), Some(token))).await;
        assert_eq!(status, StatusCode::OK, "{token}");
        assert!(body.contains(ID));
    }
}

#[tokio::test]
async fn without_quewd_auth_nothing_is_read() {
    let home = home();
    for (request, expected) in [
        (get("/sessions", Some(APP), None), StatusCode::UNAUTHORIZED),
        (get("/sessions", None, None), StatusCode::FORBIDDEN),
        (
            get("/sessions", None, Some(PERSON_TOKEN)),
            StatusCode::FORBIDDEN,
        ),
        (
            get("/sessions", Some(APP), Some("stranger-token")),
            StatusCode::UNAUTHORIZED,
        ),
        (
            get("/sessions", Some(APP), Some("forged")),
            StatusCode::UNAUTHORIZED,
        ),
        (
            get("/hermes/conversations", Some(APP), None),
            StatusCode::UNAUTHORIZED,
        ),
        (
            get(
                "/sessions",
                Some("http://localhost:5173"),
                Some(PERSON_TOKEN),
            ),
            StatusCode::FORBIDDEN,
        ),
        (
            get(
                "/sessions",
                Some("https://evil.example"),
                Some(PERSON_TOKEN),
            ),
            StatusCode::FORBIDDEN,
        ),
    ] {
        let (status, headers, body) = send(&home, request).await;
        assert_eq!(status, expected, "{body}");
        assert!(!body.contains(ID));
        if expected == StatusCode::FORBIDDEN {
            assert!(headers.get("access-control-allow-origin").is_none());
        }
    }
    let rebound = Request::get("/sessions")
        .header("host", "attacker.example:47616")
        .header("authorization", format!("Bearer {PERSON_TOKEN}"))
        .body(Body::empty())
        .unwrap();
    assert_eq!(send(&home, rebound).await.0, StatusCode::FORBIDDEN);
    let send_without_auth = Request::post("/hermes/send")
        .header("host", "127.0.0.1:47616")
        .header("origin", APP)
        .header("content-type", "application/json")
        .body(Body::from(r#"{"key":"k","text":"hi"}"#))
        .unwrap();
    assert_eq!(
        send(&home, send_without_auth).await.0,
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn ids_never_become_paths() {
    let home = home();
    let (status, ..) = send(
        &home,
        get(
            "/sessions/claude-code/..%2F..%2Fetc",
            Some(APP),
            Some(PERSON_TOKEN),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn hermes_without_hermes_says_unavailable() {
    let home = home();
    let (status, _, _) = send(
        &home,
        get("/hermes/conversations", Some(APP), Some(PERSON_TOKEN)),
    )
    .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

fn post_send(token: Option<&str>, agent: Option<&str>) -> Request<Body> {
    let mut request = Request::post("/hermes/send")
        .header("host", "127.0.0.1:47616")
        .header("origin", APP)
        .header("content-type", "application/json");
    if let Some(token) = token {
        request = request.header("authorization", format!("Bearer {token}"));
    }
    if let Some(agent) = agent {
        request = request.header("x-quewd-agent", agent);
    }
    request
        .body(Body::from(
            serde_json::json!({"key": crate::hermes::test::KEY, "text": "on my way"}).to_string(),
        ))
        .unwrap()
}

#[tokio::test]
async fn an_agent_reply_goes_out_once_and_is_audited() {
    let home = home();
    let calls = Arc::new(std::sync::Mutex::new(Vec::new()));
    let (status, _, body) = send_with(
        &home,
        crate::hermes::test::fake_hermes(calls.clone()),
        post_send(Some(AGENT_TOKEN), Some("support-bot")),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(body.contains(r#""chatType":"dm""#), "{body}");
    let log = std::fs::read_to_string(home.path().join(crate::sends::AUDIT_FILE)).unwrap();
    assert!(
        log.contains("support-bot") && log.contains(r#""outcome":"sent""#),
        "{log}"
    );
    assert!(
        !log.contains("on my way"),
        "the text itself is never logged"
    );
}

#[tokio::test]
async fn an_unauthenticated_send_reaches_nothing() {
    let home = home();
    let calls = Arc::new(std::sync::Mutex::new(Vec::new()));
    for token in [None, Some("forged"), Some("stranger-token")] {
        let (status, ..) = send_with(
            &home,
            crate::hermes::test::fake_hermes(calls.clone()),
            post_send(token, None),
        )
        .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }
    assert!(calls.lock().unwrap().is_empty(), "Hermes was never called");
    assert!(!home.path().join(crate::sends::AUDIT_FILE).exists());
}

/// The bridge has no generic Hermes tool route: sending goes only through
/// `/hermes/send` (one channel, capped, audited), and nothing else reaches
/// Hermes' write, approval or credit-spending tools, even for the owner.
#[tokio::test]
async fn there_is_no_generic_hermes_tool_route() {
    let home = home();
    let calls = Arc::new(std::sync::Mutex::new(Vec::new()));
    for name in [
        "messages_send",
        "permissions_respond",
        "image_generate",
        "text_to_speech",
        "web_search",
    ] {
        let request = Request::post(format!("/hermes/tools/{name}"))
            .header("host", "127.0.0.1:47616")
            .header("origin", APP)
            .header("authorization", format!("Bearer {PERSON_TOKEN}"))
            .header("content-type", "application/json")
            .body(Body::from(
                serde_json::json!({"target": "telegram:1", "message": "hi"}).to_string(),
            ))
            .unwrap();
        let (status, _, body) = send_with(
            &home,
            crate::hermes::test::fake_hermes(calls.clone()),
            request,
        )
        .await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{name}: {body}");
    }
    assert!(calls.lock().unwrap().is_empty(), "Hermes was called");
}
