//! Two callers, as two devices of one person, through the real router and
//! Postgres.

use super::*;
use crate::domain::iq_character::{IqCharacterRepo, IqCharacterService};
use crate::inbound::axum_router::AgentSessionRouterState;
use crate::inbound::axum_router::iq_character::agent_iq_character_router;
use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use quewd_authorization::{
    InternalAuthConfig, JwtValidator, QuewdAuthorizationError, QuewdAuthorizationServiceImpl,
    QuewdAuthorizationState, NoBotAuthorizer, NoUserApiKeyAuthorizer, ValidatedIdentity,
};
use rootcause::Report;
use serde_json::json;
use std::sync::Arc;
use tower::ServiceExt;

const OTHER: &str = "macro|iq-character-other@example.com";

/// Reads the bearer token as the caller's user id.
#[derive(Clone, Default)]
struct BearerIsUser;

impl JwtValidator for BearerIsUser {
    fn validate_credential(
        &self,
        jwt: &str,
    ) -> Result<quewd_authorization::ValidatedCredential, Report<QuewdAuthorizationError>> {
        Ok(quewd_authorization::ValidatedCredential {
            origin: quewd_authorization::CredentialOrigin::Session,
            identity: ValidatedIdentity {
                agent_id: None,
                agent_via: None,
                routine_id: None,
                user_id: jwt.to_string(),
                fusion_user_id: "fusion-user".to_string(),
                organization_id: None,
                permissions: None,
            },
        })
    }
}

fn router(pool: &PgPool) -> Router {
    let auth = QuewdAuthorizationServiceImpl::new(
        BearerIsUser,
        InternalAuthConfig {
            api_key: "test-internal-key".into(),
            default_user_id: None,
        },
        NoBotAuthorizer,
        NoUserApiKeyAuthorizer,
    );
    agent_iq_character_router(AgentSessionRouterState::new(
        IqCharacterService::new(test_repo(pool)),
        Arc::new(
            entity_access::domain::service::EntityAccessServiceImpl::new(
                entity_access::outbound::PgAccessRepository::new(pool.clone()),
            ),
        ),
        QuewdAuthorizationState::new(Arc::new(auth)),
    ))
}

async fn call(router: &Router, request: Request<Body>) -> (StatusCode, serde_json::Value) {
    let response = router.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let body = axum::body::to_bytes(response.into_body(), 8192)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&body).unwrap_or(serde_json::Value::Null),
    )
}

fn get(caller: Option<&str>) -> Request<Body> {
    let mut request = Request::get("/agent-iq-character");
    if let Some(caller) = caller {
        request = request.header(header::AUTHORIZATION, format!("Bearer {caller}"));
    }
    request.body(Body::empty()).unwrap()
}

fn put(caller: Option<&str>, body: serde_json::Value) -> Request<Body> {
    let mut request =
        Request::put("/agent-iq-character").header(header::CONTENT_TYPE, "application/json");
    if let Some(caller) = caller {
        request = request.header(header::AUTHORIZATION, format!("Bearer {caller}"));
    }
    request.body(Body::from(body.to_string())).unwrap()
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn iq_character_round_trips_and_is_forgotten_with_its_user(pool: PgPool) {
    let repo = test_repo(&pool);
    insert_user(&pool, OTHER).await;
    let other = user_id(OTHER);
    assert_eq!(repo.user_iq_character(&other).await.unwrap(), None);

    let first = json!({ "character": "R", "form": "full" });
    repo.set_user_iq_character(&other, &first).await.unwrap();
    assert_eq!(repo.user_iq_character(&other).await.unwrap(), Some(first));

    let second = json!({ "character": "W", "form": "head", "gear": ["cap"] });
    repo.set_user_iq_character(&other, &second).await.unwrap();
    assert_eq!(repo.user_iq_character(&other).await.unwrap(), Some(second));

    sqlx::query!(r#"DELETE FROM "User" WHERE id = $1"#, OTHER)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(repo.user_iq_character(&other).await.unwrap(), None);
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn two_devices_of_one_person_show_the_same_iq_character(pool: PgPool) {
    insert_user(&pool, OWNER).await;
    insert_user(&pool, OTHER).await;
    // Each device has its own router and connection, sharing only the database.
    let laptop = router(&pool);
    let phone = router(&pool);

    // Nothing picked yet.
    assert_eq!(
        call(&phone, get(Some(OWNER))).await,
        (StatusCode::OK, json!({ "character": null }))
    );

    // The laptop picks the robot in full body.
    let robot =
        json!({ "character": "R", "form": "full", "face": 3, "gear": [], "animal": "none" });
    let saved = json!({ "character": robot });
    assert_eq!(
        call(&laptop, put(Some(OWNER), saved.clone())).await,
        (StatusCode::OK, saved.clone())
    );

    // The phone shows the same one; someone else still has none.
    assert_eq!(
        call(&phone, get(Some(OWNER))).await,
        (StatusCode::OK, saved.clone())
    );
    assert_eq!(
        call(&phone, get(Some(OTHER))).await,
        (StatusCode::OK, json!({ "character": null }))
    );

    // Signed-out callers can neither read nor write it.
    assert_eq!(call(&laptop, get(None)).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(
        call(&laptop, put(None, saved.clone())).await.0,
        StatusCode::UNAUTHORIZED
    );

    // A non-object is refused and the saved one stays.
    assert_eq!(
        call(&laptop, put(Some(OWNER), json!({ "character": "W" })))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        call(&phone, get(Some(OWNER))).await,
        (StatusCode::OK, saved)
    );
}
