use std::sync::Mutex;

use axum::{
    body::Body,
    http::{Request, header},
};
use http_body_util::BodyExt;
use model_user::UserContext;
use quewd_authorization::{
    InternalIdentityClaims, MacroAuthorizationError, MacroAuthorizationService,
};
use quewd_user_id::user_id::MacroUserIdStr;
use rootcause::Report;
use serde_json::{Value, json};
use tower::ServiceExt;

use super::*;
use crate::domain::StoredSections;

const USER_ID: &str = "macro|sections-router@macro.com";

#[derive(Clone)]
struct FakeAuthorizationService;

impl MacroAuthorizationService for FakeAuthorizationService {
    async fn authorize(&self, jwt: &str) -> Result<UserContext, Report<MacroAuthorizationError>> {
        if jwt != "valid" {
            return Err(Report::new(MacroAuthorizationError::InvalidCredentials));
        }
        Ok(UserContext {
            user_id: USER_ID.to_string(),
            fusion_user_id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb".to_string(),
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

#[derive(Default)]
struct MemoryRepo {
    stored: Mutex<Option<StoredSections>>,
}

impl SectionsRepo for MemoryRepo {
    async fn get(
        &self,
        _user: &MacroUserIdStr<'_>,
    ) -> Result<Option<StoredSections>, SectionsError> {
        Ok(self.stored.lock().unwrap().clone())
    }

    async fn put(
        &self,
        _user: &MacroUserIdStr<'_>,
        document: &Value,
        base_version: i64,
    ) -> Result<i64, SectionsError> {
        let mut stored = self.stored.lock().unwrap();
        let current = stored.as_ref().map_or(0, |s| s.version);
        if current != base_version {
            return Err(SectionsError::Conflict);
        }
        *stored = Some(StoredSections {
            document: document.clone(),
            version: current + 1,
        });
        Ok(current + 1)
    }
}

fn app() -> Router {
    conversation_sections_router(SectionsRouterState::new(
        Arc::new(MemoryRepo::default()),
        MacroAuthorizationState::new(Arc::new(FakeAuthorizationService)),
    ))
}

async fn call(app: &Router, method: &str, body: Option<Value>, jwt: &str) -> (StatusCode, Value) {
    let request = Request::builder()
        .method(method)
        .uri("/")
        .header(header::AUTHORIZATION, format!("Bearer {jwt}"))
        .header(header::CONTENT_TYPE, "application/json")
        .body(match body {
            Some(body) => Body::from(body.to_string()),
            None => Body::empty(),
        })
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

fn document(name: &str) -> Value {
    json!({ "version": 1, "sections": [{ "id": "s1", "name": name }], "placements": {}, "classified": {} })
}

#[tokio::test]
async fn nothing_stored_reads_as_version_zero() {
    let (status, body) = call(&app(), "GET", None, "valid").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, json!({ "document": null, "version": 0 }));
}

#[tokio::test]
async fn a_write_then_a_read_round_trips_and_raises_the_version() {
    let app = app();
    let (status, body) = call(
        &app,
        "PUT",
        Some(json!({ "document": document("Work"), "baseVersion": 0 })),
        "valid",
    )
    .await;
    assert_eq!((status, body), (StatusCode::OK, json!({ "version": 1 })));
    let (_, read) = call(&app, "GET", None, "valid").await;
    assert_eq!(read["version"], 1);
    assert_eq!(read["document"]["sections"][0]["name"], "Work");
}

#[tokio::test]
async fn a_stale_write_is_a_conflict_and_changes_nothing() {
    let app = app();
    call(
        &app,
        "PUT",
        Some(json!({ "document": document("Work"), "baseVersion": 0 })),
        "valid",
    )
    .await;
    let (status, _) = call(
        &app,
        "PUT",
        Some(json!({ "document": document("Other"), "baseVersion": 0 })),
        "valid",
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (_, read) = call(&app, "GET", None, "valid").await;
    assert_eq!(read["document"]["sections"][0]["name"], "Work");
}

#[tokio::test]
async fn an_invalid_document_is_refused() {
    let (status, _) = call(
        &app(),
        "PUT",
        Some(json!({ "document": { "version": 9 }, "baseVersion": 0 })),
        "valid",
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn it_needs_a_signed_in_user() {
    let (status, _) = call(&app(), "GET", None, "bad").await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}
