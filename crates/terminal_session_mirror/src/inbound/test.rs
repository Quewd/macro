use std::sync::{Arc, Mutex};

use axum::body::{Body, to_bytes};
use axum::http::{Request, StatusCode};
use model_user::UserContext;
use quewd_authorization::{InternalIdentityClaims, MacroAuthorizationError};
use quewd_user_id::user_id::MacroUserIdStr;
use rootcause::Report;
use tower::ServiceExt as _;

use super::*;

const ERIC: &str = "macro|eric@quewd.local";

/// Admits the token `eric` as Eric and nothing else.
#[derive(Clone)]
struct TestAuthorizationService;

impl MacroAuthorizationService for TestAuthorizationService {
    async fn authorize(&self, jwt: &str) -> Result<UserContext, Report<MacroAuthorizationError>> {
        if jwt != "eric" {
            return Err(Report::new(MacroAuthorizationError::InvalidCredentials));
        }
        Ok(UserContext {
            user_id: ERIC.to_owned(),
            fusion_user_id: "fusion-eric".to_owned(),
            permissions: None,
            organization_id: None,
        })
    }

    async fn authorize_identity(
        &self,
        jwt: &str,
    ) -> Result<quewd_authorization::ValidatedCredential, Report<MacroAuthorizationError>> {
        self.authorize(jwt)
            .await
            .map(quewd_authorization::ValidatedCredential::session)
    }

    async fn authorize_internal(
        &self,
        _provided_key: &str,
        _claims: InternalIdentityClaims,
    ) -> Result<Option<UserContext>, Report<MacroAuthorizationError>> {
        Err(Report::new(MacroAuthorizationError::InvalidCredentials))
    }
}

/// Records who replaced what, and lists one canned row.
#[derive(Default)]
struct Recorder {
    replaced: Mutex<Vec<(String, String, usize)>>,
}

impl SessionMirror for Recorder {
    async fn replace(
        &self,
        user_id: &MacroUserIdStr<'_>,
        computer: ComputerName,
        sessions: Vec<MirroredSession>,
    ) -> Result<(), MirrorError> {
        if let Ok(mut replaced) = self.replaced.lock() {
            replaced.push((user_id.to_string(), computer.as_str().to_owned(), sessions.len()));
        }
        Ok(())
    }

    async fn list(&self, _user_id: &MacroUserIdStr<'_>) -> Result<Vec<ComputerSession>, MirrorError> {
        Ok(Vec::new())
    }
}

fn app() -> (Router, Arc<Recorder>) {
    let recorder = Arc::new(Recorder::default());
    let state = MirrorRouterState::new(
        recorder.clone(),
        MacroAuthorizationState::new(Arc::new(TestAuthorizationService)),
    );
    (terminal_session_mirror_router(state), recorder)
}

fn put(token: Option<&str>, body: &str) -> Request<Body> {
    let builder = Request::builder()
        .uri("/terminal-sessions")
        .method("PUT")
        .header("content-type", "application/json");
    let builder = match token {
        Some(token) => builder.header("authorization", format!("Bearer {token}")),
        None => builder,
    };
    builder.body(Body::from(body.to_owned())).unwrap()
}

const LIST: &str = r#"{"computer":"Mac Studio","sessions":[{"source":"grok","id":"76370934-d6e9-4df1-b579-be673f68449f","title":"Swarm","project":"q","cwd":"/w/q","startedIn":"grok-app","lastActivityAt":"2026-12-11T10:00:00Z"}]}"#;

#[tokio::test]
async fn the_signed_in_person_replaces_their_own_list() {
    let (app, recorder) = app();
    let response = app.oneshot(put(Some("eric"), LIST)).await.unwrap();
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert_eq!(
        *recorder.replaced.lock().unwrap(),
        [(ERIC.to_owned(), "Mac Studio".to_owned(), 1)]
    );
}

#[tokio::test]
async fn no_token_or_a_bad_one_changes_nothing() {
    for token in [None, Some("someone-else")] {
        let (app, recorder) = app();
        let response = app.oneshot(put(token, LIST)).await.unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{token:?}");
        assert!(recorder.replaced.lock().unwrap().is_empty());
    }
}

#[tokio::test]
async fn an_id_that_could_be_a_path_is_refused() {
    let (app, recorder) = app();
    let body = LIST.replace("76370934-d6e9-4df1-b579-be673f68449f", "../../etc/passwd");
    let response = app.oneshot(put(Some("eric"), &body)).await.unwrap();
    assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert!(recorder.replaced.lock().unwrap().is_empty());
    let _ = to_bytes(response.into_body(), 1024).await;
}
