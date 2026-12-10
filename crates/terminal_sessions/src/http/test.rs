use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt as _;
use tower::ServiceExt as _;

use super::*;

const ID: &str = "11111111-2222-4333-8444-555555555555";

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

fn get(uri: &str, origin: Option<&str>, bridge: bool) -> Request<Body> {
    let mut request = Request::get(uri).header("host", "127.0.0.1:47616");
    if let Some(origin) = origin {
        request = request.header("origin", origin);
    }
    if bridge {
        request = request.header(BRIDGE_HEADER, "1");
    }
    request.body(Body::empty()).unwrap()
}

async fn send(
    home: &tempfile::TempDir,
    request: Request<Body>,
) -> (StatusCode, axum::http::HeaderMap, String) {
    let response = router(
        home.path().to_owned(),
        std::sync::Arc::new(crate::hermes::Hermes::new(std::sync::Arc::new(|| {
            Err(std::io::Error::other("no hermes here"))
        }))),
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
async fn the_app_lists_and_reads_sessions() {
    let home = home();
    let (status, headers, body) =
        send(&home, get("/sessions", Some("http://localhost:3002"), true)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        headers["access-control-allow-origin"],
        "http://localhost:3002"
    );
    assert!(body.contains(ID) && body.contains("hello there"), "{body}");
    assert!(!body.contains(".jsonl"), "file paths stay private: {body}");

    let (status, _, body) = send(
        &home,
        get(
            &format!("/sessions/claude-code/{ID}?after=0"),
            Some("tauri://localhost"),
            true,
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
async fn other_sites_and_plain_requests_are_refused() {
    let home = home();
    for request in [
        get("/sessions", Some("https://evil.example"), true),
        get("/sessions", Some("http://localhost.evil.example:80"), true),
        get("/sessions", Some("http://localhost:3002"), false),
        get("/sessions", None, false),
    ] {
        let (status, headers, body) = send(&home, request).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
        assert!(headers.get("access-control-allow-origin").is_none());
        assert!(!body.contains(ID));
    }
    let rebound = Request::get("/sessions")
        .header("host", "attacker.example:47616")
        .header(BRIDGE_HEADER, "1")
        .body(Body::empty())
        .unwrap();
    assert_eq!(send(&home, rebound).await.0, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn nothing_but_reads() {
    let home = home();
    let post = Request::post("/sessions")
        .header("host", "127.0.0.1:47616")
        .header(BRIDGE_HEADER, "1")
        .body(Body::empty())
        .unwrap();
    assert_ne!(send(&home, post).await.0, StatusCode::OK);
    // The send step is guarded like every read: no other site, no plain form post.
    for (origin, bridge) in [(Some("https://evil.example"), true), (Some("http://localhost:3002"), false)] {
        let mut request = Request::post("/hermes/drafts/abc/send").header("host", "127.0.0.1:47616");
        if let Some(origin) = origin {
            request = request.header("origin", origin);
        }
        if bridge {
            request = request.header(BRIDGE_HEADER, "1");
        }
        let (status, ..) = send(&home, request.body(Body::empty()).unwrap()).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
    }
    let unknown = Request::post("/hermes/drafts/abc/send")
        .header("host", "127.0.0.1:47616")
        .header(BRIDGE_HEADER, "1")
        .body(Body::empty())
        .unwrap();
    assert_eq!(send(&home, unknown).await.0, StatusCode::GONE, "no draft, nothing sent");
    let (status, ..) = send(
        &home,
        get("/sessions/claude-code/..%2F..%2Fetc", None, true),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn hermes_without_hermes_says_unavailable_and_is_guarded() {
    let home = home();
    let (status, _, _) = send(
        &home,
        get("/hermes/conversations", Some("http://localhost:3002"), true),
    )
    .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    let (status, _, _) = send(
        &home,
        get("/hermes/conversations", Some("https://evil.example"), true),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _, _) = send(&home, get("/hermes/messages?key=x", None, false)).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}
