use std::sync::{Arc, Mutex as StdMutex};

use super::*;

pub(crate) const OWNER: &str = "macro|owner@example.com";
pub(crate) const PERSON_TOKEN: &str = "person-token";
pub(crate) const AGENT_TOKEN: &str = "agent-token";
pub(crate) const TEAM_BOT_TOKEN: &str = "team-bot-token";

/// A stand-in for Quewd's `/user/me`: the owner's own session, an agent's
/// token (it carries its owner's id), a team bot, a stranger, and junk.
pub(crate) fn fake_quewd(asked: Arc<StdMutex<u32>>) -> Arc<Verify> {
    Arc::new(move |token: String| {
        *asked.lock().unwrap() += 1;
        Box::pin(async move {
            match token.as_str() {
                PERSON_TOKEN | AGENT_TOKEN => Some(Caller {
                    user_id: OWNER.to_owned(),
                    organization_id: None,
                }),
                TEAM_BOT_TOKEN => Some(Caller {
                    user_id: "macro|bot-7@agents.example.com".to_owned(),
                    organization_id: Some(42),
                }),
                "stranger-token" => Some(Caller {
                    user_id: "macro|someone-else@example.com".to_owned(),
                    organization_id: Some(9),
                }),
                _ => None,
            }
        })
    })
}

pub(crate) fn settings() -> Settings {
    Settings {
        auth_url: String::new(),
        allowed_users: vec![OWNER.to_owned()],
        allowed_organizations: vec![42],
        origins: vec!["http://localhost:3009".to_owned()],
    }
}

#[tokio::test]
async fn quewd_people_agents_and_team_bots_get_in_and_nobody_else() {
    let access = Access::new(settings(), fake_quewd(Arc::default()));
    assert!(access.allows(PERSON_TOKEN).await, "the signed-in owner");
    assert!(
        access.allows(AGENT_TOKEN).await,
        "an agent acting for the owner"
    );
    assert!(
        access.allows(TEAM_BOT_TOKEN).await,
        "a bot of the owner's team"
    );
    assert!(!access.allows("stranger-token").await, "another Quewd user");
    assert!(!access.allows("not-a-quewd-token").await);
    assert!(!access.allows("").await);
}

#[tokio::test(start_paused = true)]
async fn answers_are_cached_briefly() {
    let asked = Arc::new(StdMutex::new(0));
    let access = Access::new(settings(), fake_quewd(asked.clone()));
    assert!(access.allows(PERSON_TOKEN).await);
    assert!(access.allows(PERSON_TOKEN).await);
    assert_eq!(
        *asked.lock().unwrap(),
        1,
        "polling does not ask Quewd each time"
    );
    tokio::time::advance(ALLOWED_FOR + Duration::from_secs(1)).await;
    assert!(access.allows(PERSON_TOKEN).await);
    assert_eq!(
        *asked.lock().unwrap(),
        2,
        "a revoked token stops working within a minute"
    );
}

#[test]
fn only_exact_app_origins() {
    let access = Access::new(settings(), fake_quewd(Arc::default()));
    for origin in [
        "tauri://localhost",
        "https://tauri.localhost",
        "https://app.quewd.com",
        "http://localhost:3009",
    ] {
        assert!(access.origin_allowed(origin), "{origin}");
    }
    for origin in [
        "http://localhost:5173",
        "http://127.0.0.1:3009",
        "https://app.quewd.com.evil.example",
        "https://evil.example",
    ] {
        assert!(!access.origin_allowed(origin), "{origin}");
    }
}

#[tokio::test]
async fn asks_quewds_user_me_with_the_callers_token() {
    use axum::http::{HeaderMap, StatusCode};
    use axum::response::IntoResponse;
    let me = axum::Router::new().route(
        "/user/me",
        axum::routing::get(|headers: HeaderMap| async move {
            match headers.get("authorization").and_then(|h| h.to_str().ok()) {
                Some("Bearer agent-token") => axum::Json(serde_json::json!({
                    "user_id": OWNER, "permissions": []
                }))
                .into_response(),
                _ => StatusCode::UNAUTHORIZED.into_response(),
            }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, me).await.unwrap() });
    let access = Access::quewd(Settings {
        auth_url: format!("http://{address}/"),
        ..settings()
    });
    assert!(access.allows(AGENT_TOKEN).await);
    assert!(!access.allows("forged").await);
}
