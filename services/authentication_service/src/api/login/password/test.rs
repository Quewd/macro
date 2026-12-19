//! The handler's refusals are built in `service::password_login`; these check
//! the route keeps using them.
use crate::service::password_login::refusal;
use axum::http::StatusCode;
use fusionauth::error::FusionAuthClientError;

#[test]
fn a_wrong_email_or_password_is_a_401() {
    for error in [
        FusionAuthClientError::IncorrectCode,
        FusionAuthClientError::UserDoesNotExist,
    ] {
        assert_eq!(refusal(&error).0, StatusCode::UNAUTHORIZED, "{error}");
    }
}

#[test]
fn a_real_failure_stays_a_500() {
    assert_eq!(
        refusal(&FusionAuthClientError::InvalidGrant).0,
        StatusCode::INTERNAL_SERVER_ERROR
    );
}

// Handler-level tests: the real sign-in and change-password code over a real
// Redis, a real Postgres (the block list) and FusionAuth answered by wiremock.
// They need `REDIS_TEST_URL` and `DATABASE_URL`; without them they say so and pass.
mod handlers {
    use std::time::{Duration, Instant};

    use axum::{body::to_bytes, http::StatusCode, response::Response};
    use fusionauth::FusionAuthClient;
    use model::authentication::login::request::PasswordRequest;
    use quewd_cache_client::QuewdCache;
    use serde_json::json;
    use sqlx::postgres::PgPoolOptions;
    use wiremock::{
        Mock, MockServer, ResponseTemplate,
        matchers::{body_partial_json, method, path, query_param},
    };

    use crate::{
        api::{
            login::password::{PasswordSignInDeps, sign_in},
            user::password::{ChangePasswordDeps, SetPasswordRequest, change_password},
        },
        service::password_login::{MAX_FAILURES, REFUSAL_FLOOR, fresh_proof_hash, new_fresh_proof},
    };

    const RIGHT: &str = "right-password-1";

    struct Rig {
        fa: MockServer,
        auth: FusionAuthClient,
        cache: QuewdCache,
        db: sqlx::PgPool,
        email: String,
        ip: String,
        /// Unique per test: the fresh-sign-in marker is kept per user, and the
        /// tests run side by side against one Redis.
        user_id: String,
    }

    fn unique() -> String {
        quewd_uuid::Uuid::new_v4().simple().to_string()
    }

    async fn rig() -> Option<Rig> {
        let (Ok(redis), Ok(db)) = (
            std::env::var("REDIS_TEST_URL"),
            std::env::var("DATABASE_URL"),
        ) else {
            eprintln!("REDIS_TEST_URL or DATABASE_URL not set; skipping");
            return None;
        };
        let user_id = format!("fusion-{}", unique());
        let fa = MockServer::start().await;
        // The right password signs in; anything else is FusionAuth's 404.
        Mock::given(method("POST"))
            .and(path("/api/login"))
            .and(body_partial_json(json!({ "password": RIGHT })))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "token": "access", "refreshToken": "refresh", "user": { "id": user_id }
            })))
            .mount(&fa)
            .await;
        Mock::given(method("POST"))
            .and(path("/api/login"))
            .respond_with(ResponseTemplate::new(404))
            .mount(&fa)
            .await;
        let auth = FusionAuthClient::new(
            "api-key".into(),
            "application-id".into(),
            "client-secret".into(),
            fa.uri(),
            "http://localhost/oauth/redirect".into(),
            "google-client-id".into(),
            "google-client-secret".into(),
        );
        let db = PgPoolOptions::new()
            .max_connections(8)
            .connect(&db)
            .await
            .unwrap();
        let id = unique();
        Some(Rig {
            fa,
            auth,
            cache: QuewdCache::new(&redis),
            db,
            email: format!("person-{id}@example.com"),
            ip: format!("ip-{id}"),
            user_id,
        })
    }

    impl Rig {
        async fn try_password(
            &self,
            password: &str,
        ) -> Result<model::response::UserTokensResponse, Response> {
            self.try_as(&self.email, &self.ip, password).await
        }

        async fn try_as(
            &self,
            email: &str,
            ip: &str,
            password: &str,
        ) -> Result<model::response::UserTokensResponse, Response> {
            let deps = PasswordSignInDeps {
                auth_client: &self.auth,
                cache: &self.cache,
                db: &self.db,
            };
            sign_in(
                &deps,
                ip,
                PasswordRequest {
                    email: email.into(),
                    password: password.into(),
                },
            )
            .await
        }

        async fn login_calls(&self) -> usize {
            self.fa
                .received_requests()
                .await
                .unwrap()
                .iter()
                .filter(|r| r.url.path() == "/api/login")
                .count()
        }
    }

    async fn status_and_body(response: Response) -> (StatusCode, String) {
        let status = response.status();
        let body = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        (status, String::from_utf8(body.to_vec()).unwrap())
    }

    #[tokio::test]
    async fn the_right_password_signs_in_and_a_wrong_one_does_not() {
        let Some(rig) = rig().await else { return };

        let wrong = rig.try_password("wrong-password").await.unwrap_err();
        assert_eq!(wrong.status(), StatusCode::UNAUTHORIZED);

        let tokens = rig.try_password(RIGHT).await.unwrap();
        assert_eq!(tokens.access_token, "access");
        assert!(tokens.fresh_proof.is_some());
    }

    #[tokio::test]
    async fn ten_wrong_passwords_lock_the_address_even_for_the_right_one() {
        let Some(rig) = rig().await else { return };
        for _ in 0..MAX_FAILURES {
            let refused = rig.try_password("wrong-password").await.unwrap_err();
            assert_eq!(refused.status(), StatusCode::UNAUTHORIZED);
        }
        let locked = rig.try_password(RIGHT).await.unwrap_err();
        assert_eq!(locked.status(), StatusCode::TOO_MANY_REQUESTS);
        // The locked tries never reached FusionAuth.
        assert_eq!(rig.login_calls().await, MAX_FAILURES as usize);
    }

    #[tokio::test]
    async fn a_good_sign_in_clears_the_count() {
        let Some(rig) = rig().await else { return };
        for _ in 0..(MAX_FAILURES - 1) {
            rig.try_password("wrong-password").await.unwrap_err();
        }
        rig.try_password(RIGHT).await.unwrap();
        // Nine more wrong ones are still not a lock.
        for _ in 0..(MAX_FAILURES - 1) {
            let refused = rig.try_password("wrong-password").await.unwrap_err();
            assert_eq!(refused.status(), StatusCode::UNAUTHORIZED);
        }
    }

    #[tokio::test]
    async fn an_unknown_address_and_a_wrong_password_are_the_same_answer_after_the_same_wait() {
        let Some(rig) = rig().await else { return };

        // FusionAuth answers an unknown login faster; make that so here too.
        let started = Instant::now();
        let unknown = rig
            .try_as(
                &format!("nobody-{}@example.com", unique()),
                &rig.ip,
                "whatever-1",
            )
            .await
            .unwrap_err();
        let unknown_took = started.elapsed();
        let started = Instant::now();
        let wrong = rig.try_password("wrong-password").await.unwrap_err();
        let wrong_took = started.elapsed();

        let (unknown_status, unknown_body) = status_and_body(unknown).await;
        let (wrong_status, wrong_body) = status_and_body(wrong).await;
        assert_eq!(unknown_status, wrong_status);
        assert_eq!(unknown_body, wrong_body);
        assert!(unknown_took >= REFUSAL_FLOOR, "{unknown_took:?}");
        assert!(wrong_took >= REFUSAL_FLOOR, "{wrong_took:?}");
    }

    #[tokio::test]
    async fn a_blocked_address_is_refused_like_a_wrong_password_without_asking_fusionauth() {
        let Some(rig) = rig().await else { return };
        sqlx::query(r#"INSERT INTO "BlockedEmail" (email) VALUES ($1)"#)
            .bind(&rig.email)
            .execute(&rig.db)
            .await
            .unwrap();

        let blocked = rig.try_password(RIGHT).await.unwrap_err();
        let (blocked_status, blocked_body) = status_and_body(blocked).await;
        let wrong = rig
            .try_as(
                &format!("other-{}@example.com", unique()),
                &rig.ip,
                "wrong-password",
            )
            .await
            .unwrap_err();
        let (wrong_status, wrong_body) = status_and_body(wrong).await;

        assert_eq!(blocked_status, wrong_status);
        assert_eq!(blocked_body, wrong_body);
        assert_eq!(
            rig.login_calls().await,
            1,
            "only the unblocked address was asked"
        );
        sqlx::query(r#"DELETE FROM "BlockedEmail" WHERE email = $1"#)
            .bind(&rig.email)
            .execute(&rig.db)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn parallel_guesses_cannot_get_past_the_limit() {
        let Some(rig) = rig().await else { return };
        let rig = std::sync::Arc::new(rig);
        let mut tasks = Vec::new();
        for _ in 0..40 {
            let rig = rig.clone();
            tasks.push(tokio::spawn(async move {
                rig.try_password("wrong-password")
                    .await
                    .unwrap_err()
                    .status()
            }));
        }
        let mut statuses = Vec::new();
        for task in tasks {
            statuses.push(task.await.unwrap());
        }
        let reached = statuses
            .iter()
            .filter(|s| **s == StatusCode::UNAUTHORIZED)
            .count();
        assert_eq!(reached, MAX_FAILURES as usize, "{statuses:?}");
        assert_eq!(rig.login_calls().await, MAX_FAILURES as usize);
    }

    #[tokio::test]
    async fn one_network_address_is_limited_across_many_emails() {
        let Some(rig) = rig().await else { return };
        let mut limited = 0;
        for _ in 0..40 {
            let email = format!("p-{}@example.com", unique());
            let refused = rig
                .try_as(&email, &rig.ip, "wrong-password")
                .await
                .unwrap_err();
            if refused.status() == StatusCode::TOO_MANY_REQUESTS {
                limited += 1;
            }
        }
        assert_eq!(limited, 10, "30 tries a minute, then refused");
    }

    #[tokio::test]
    async fn when_the_count_cannot_be_kept_the_answer_is_no() {
        let Some(mut rig) = rig().await else { return };
        // Nothing listens here.
        rig.cache = QuewdCache::new("redis://127.0.0.1:1");
        let refused = rig.try_password(RIGHT).await.unwrap_err();
        assert_eq!(refused.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(rig.login_calls().await, 0);
    }

    // ---- changing a password ----

    async fn signed_in(rig: &Rig) -> String {
        rig.try_password(RIGHT).await.unwrap().fresh_proof.unwrap()
    }

    fn request(password: &str, current: Option<&str>, proof: Option<String>) -> SetPasswordRequest {
        SetPasswordRequest {
            password: password.into(),
            current_password: current.map(str::to_owned),
            fresh_proof: proof,
        }
    }

    async fn change(
        rig: &Rig,
        req: SetPasswordRequest,
    ) -> Result<Option<model::response::UserTokensResponse>, Response> {
        let deps = ChangePasswordDeps {
            auth_client: &rig.auth,
            cache: &rig.cache,
        };
        change_password(&deps, &rig.user_id, &rig.email, req).await
    }

    async fn mock_change_endpoints(rig: &Rig) {
        Mock::given(method("PATCH"))
            .and(path(format!("/api/user/{}", rig.user_id)))
            .respond_with(ResponseTemplate::new(200))
            .mount(&rig.fa)
            .await;
        Mock::given(method("DELETE"))
            .and(path("/api/jwt/refresh"))
            .and(query_param("userId", rig.user_id.as_str()))
            .respond_with(ResponseTemplate::new(200))
            .expect(1)
            .mount(&rig.fa)
            .await;
    }

    #[tokio::test]
    async fn the_device_that_signed_in_can_set_a_password_and_every_other_session_ends() {
        let Some(rig) = rig().await else { return };
        mock_change_endpoints(&rig).await;
        let proof = signed_in(&rig).await;

        // The new password signs back in; the mock accepts RIGHT only.
        let tokens = change(&rig, request(RIGHT, None, Some(proof)))
            .await
            .unwrap()
            .expect("signed back in");
        assert_eq!(tokens.access_token, "access");
        assert!(tokens.fresh_proof.is_some());
        // `expect(1)` on the revoke is checked when the server drops.
    }

    #[tokio::test]
    async fn without_the_proof_or_the_current_password_it_is_refused() {
        let Some(rig) = rig().await else { return };
        signed_in(&rig).await;

        let missing = change(&rig, request("new-password-1", None, None))
            .await
            .unwrap_err();
        assert_eq!(missing.status(), StatusCode::FORBIDDEN);

        // Another session of the same person has no proof; a made-up one fails.
        let (guess, _) = new_fresh_proof();
        let wrong = change(&rig, request("new-password-1", None, Some(guess)))
            .await
            .unwrap_err();
        assert_eq!(wrong.status(), StatusCode::FORBIDDEN);
        assert_eq!(fresh_proof_hash("x").len(), 64);
    }

    #[tokio::test]
    async fn the_proof_stops_working_when_the_person_signs_in_again() {
        let Some(rig) = rig().await else { return };
        let first = signed_in(&rig).await;
        let _second = signed_in(&rig).await;

        let refused = change(&rig, request("new-password-1", None, Some(first)))
            .await
            .unwrap_err();
        assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn the_current_password_works_without_a_proof_and_a_wrong_one_is_counted() {
        let Some(rig) = rig().await else { return };
        Mock::given(method("POST"))
            .and(path("/api/user/change-password"))
            .and(body_partial_json(
                json!({ "currentPassword": "old-password-1" }),
            ))
            .respond_with(ResponseTemplate::new(200))
            .mount(&rig.fa)
            .await;
        Mock::given(method("POST"))
            .and(path("/api/user/change-password"))
            .respond_with(ResponseTemplate::new(404))
            .mount(&rig.fa)
            .await;
        mock_change_endpoints(&rig).await;
        // The sign back in uses the new password.
        Mock::given(method("POST"))
            .and(path("/api/login"))
            .and(body_partial_json(json!({ "password": "new-password-1" })))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "token": "new-access", "refreshToken": "new-refresh", "user": { "id": rig.user_id }
            })))
            .with_priority(1)
            .mount(&rig.fa)
            .await;

        let wrong = change(&rig, request("new-password-1", Some("not-it"), None))
            .await
            .unwrap_err();
        assert_eq!(wrong.status(), StatusCode::BAD_REQUEST);
        assert_eq!(
            rig.cache.get_password_failures(&rig.email).await.unwrap(),
            1
        );

        let tokens = change(
            &rig,
            request("new-password-1", Some("old-password-1"), None),
        )
        .await
        .unwrap()
        .expect("signed back in");
        assert_eq!(tokens.access_token, "new-access");
        // A change that worked clears the count.
        assert_eq!(
            rig.cache.get_password_failures(&rig.email).await.unwrap(),
            0
        );
    }

    #[tokio::test]
    async fn guessing_the_current_password_locks_like_signing_in_does() {
        let Some(rig) = rig().await else { return };
        Mock::given(method("POST"))
            .and(path("/api/user/change-password"))
            .respond_with(ResponseTemplate::new(404))
            .mount(&rig.fa)
            .await;
        for _ in 0..MAX_FAILURES {
            let refused = change(&rig, request("new-password-1", Some("guess"), None))
                .await
                .unwrap_err();
            assert_eq!(refused.status(), StatusCode::BAD_REQUEST);
        }
        let locked = change(&rig, request("new-password-1", Some("guess"), None))
            .await
            .unwrap_err();
        assert_eq!(locked.status(), StatusCode::TOO_MANY_REQUESTS);
        let _ = Duration::from_secs(0);
    }
}
