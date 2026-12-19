use super::*;
use crate::domain::q_thread::QThreadRepo;

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn q_thread_round_trips_and_is_forgotten_with_its_session(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot_id = create_test_bot(&pool).await;
    let owner = user_id(OWNER);
    assert_eq!(repo.user_q_thread(&owner).await.unwrap(), None);

    let first = create_session(&repo, new_session(bot_id, None, None))
        .await
        .id;
    repo.set_user_q_thread(&owner, first).await.unwrap();
    assert_eq!(repo.user_q_thread(&owner).await.unwrap(), Some(first));

    let second = create_session(&repo, new_session(bot_id, None, None))
        .await
        .id;
    repo.set_user_q_thread(&owner, second).await.unwrap();
    assert_eq!(repo.user_q_thread(&owner).await.unwrap(), Some(second));

    AgentSessionRepo::delete(&repo, second).await.unwrap();
    assert_eq!(repo.user_q_thread(&owner).await.unwrap(), None);
}

mod routes {
    //! Two callers, as two devices of one person, through the real router,
    //! the real entity access checks and Postgres.

    use super::*;
    use crate::domain::q_thread::QThreadService;
    use crate::inbound::axum_router::AgentSessionRouterState;
    use crate::inbound::axum_router::q_thread::agent_q_thread_router;
    use axum::Router;
    use axum::body::Body;
    use axum::http::{Request, StatusCode, header};
    use quewd_authorization::{
        InternalAuthConfig, JwtValidator, QuewdAuthorizationError, QuewdAuthorizationServiceImpl,
        QuewdAuthorizationState, NoBotAuthorizer, NoUserApiKeyAuthorizer, ValidatedIdentity,
    };
    use rootcause::Report;
    use std::sync::Arc;
    use tower::ServiceExt;

    const STRANGER: &str = "macro|q-thread-stranger@example.com";

    /// Reads the bearer token as the caller's user id.
    #[derive(Clone, Default)]
    struct BearerIsUser;

    impl JwtValidator for BearerIsUser {
        fn validate_credential(
            &self,
            jwt: &str,
        ) -> Result<quewd_authorization::ValidatedCredential, Report<QuewdAuthorizationError>>
        {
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
        agent_q_thread_router(AgentSessionRouterState::new(
            QThreadService::new(test_repo(pool)),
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

    fn get(caller: &str) -> Request<Body> {
        Request::get("/agent-q-thread")
            .header(header::AUTHORIZATION, format!("Bearer {caller}"))
            .body(Body::empty())
            .unwrap()
    }

    fn put(caller: &str, session: AgentSessionId) -> Request<Body> {
        Request::put(format!("/agent-sessions/{session}/q-thread"))
            .header(header::AUTHORIZATION, format!("Bearer {caller}"))
            .body(Body::empty())
            .unwrap()
    }

    #[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
    async fn two_devices_of_one_person_open_the_same_q_thread(pool: PgPool) {
        let repo = test_repo(&pool);
        let bot_id = create_test_bot(&pool).await;
        insert_user(&pool, STRANGER).await;
        // Each device has its own router and connection, sharing only the database.
        let laptop = router(&pool);
        let phone = router(&pool);

        // Neither device has a Q thread yet.
        assert_eq!(
            call(&laptop, get(OWNER)).await,
            (StatusCode::OK, serde_json::json!({ "sessionId": null }))
        );

        // The laptop opens Q: it starts a session and saves it.
        let session = create_session(&repo, new_session(bot_id, None, None))
            .await
            .id;
        let saved = serde_json::json!({ "sessionId": session.to_string() });
        assert_eq!(
            call(&laptop, put(OWNER, session)).await,
            (StatusCode::OK, saved.clone())
        );

        // The phone reads the same thread.
        assert_eq!(call(&phone, get(OWNER)).await, (StatusCode::OK, saved));

        // Someone else can't take it: entity access refuses them.
        assert!(
            call(&phone, put(STRANGER, session))
                .await
                .0
                .is_client_error()
        );
        assert_eq!(
            call(&laptop, get(OWNER)).await.1["sessionId"],
            session.to_string()
        );
        assert_eq!(
            call(&phone, get(STRANGER)).await,
            (StatusCode::OK, serde_json::json!({ "sessionId": null }))
        );
    }
}
