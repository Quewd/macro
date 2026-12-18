use serde_json::json;
use wiremock::matchers::{body_json, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;

fn client(base_url: String) -> FusionAuthClient {
    FusionAuthClient::new(
        "api-key".into(),
        "application-id".into(),
        "client-secret".into(),
        base_url,
        "http://localhost:28011/oauth/redirect".into(),
        "google-client-id".into(),
        "google-client-secret".into(),
    )
}

fn policy_error() -> ResponseTemplate {
    ResponseTemplate::new(400).set_body_json(json!({
        "fieldErrors": {
            "user.password": [
                { "code": "[tooShort]user.password", "message": "Password must be at least 8 characters." }
            ]
        }
    }))
}

#[tokio::test]
async fn a_wrong_password_is_an_incorrect_login_and_a_right_one_returns_tokens() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/api/login"))
        .and(body_json(json!({
            "applicationId": "application-id",
            "loginId": "user@example.com",
            "password": "wrong",
        })))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/api/login"))
        .and(body_json(json!({
            "applicationId": "application-id",
            "loginId": "user@example.com",
            "password": "right-password",
        })))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({ "token": "access", "refreshToken": "refresh" })),
        )
        .mount(&server)
        .await;
    let client = client(server.uri());

    assert!(matches!(
        client.password_login("user@example.com", "wrong").await,
        Err(FusionAuthClientError::IncorrectCode)
    ));
    assert_eq!(
        client
            .password_login("user@example.com", "right-password")
            .await
            .unwrap(),
        ("access".to_string(), "refresh".to_string())
    );
}

#[tokio::test]
async fn setting_a_password_records_that_the_person_chose_it() {
    let server = MockServer::start().await;
    Mock::given(method("PATCH"))
        .and(path("/api/user/user-id"))
        .and(body_json(json!({
            "user": { "password": "new-password", "data": { "passwordSet": true } }
        })))
        .respond_with(
            ResponseTemplate::new(200).set_body_json(json!({ "user": { "id": "user-id" } })),
        )
        .expect(1)
        .mount(&server)
        .await;

    client(server.uri())
        .set_user_password("user-id", "new-password")
        .await
        .unwrap();
}

#[tokio::test]
async fn a_policy_refusal_carries_fusionauths_own_words() {
    let server = MockServer::start().await;
    Mock::given(method("PATCH"))
        .and(path("/api/user/user-id"))
        .respond_with(policy_error())
        .mount(&server)
        .await;

    let error = client(server.uri())
        .set_user_password("user-id", "short")
        .await
        .unwrap_err();

    match error {
        SetPasswordError::Rejected(messages) => {
            assert_eq!(messages, vec!["Password must be at least 8 characters."]);
        }
        other => panic!("expected a policy refusal, got {other:?}"),
    }
}

#[tokio::test]
async fn changing_with_the_wrong_current_password_is_refused() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/api/user/change-password"))
        .and(body_json(json!({
            "loginId": "user@example.com",
            "applicationId": "application-id",
            "currentPassword": "not-it",
            "password": "new-password",
        })))
        .respond_with(ResponseTemplate::new(404))
        .expect(1)
        .mount(&server)
        .await;

    let error = client(server.uri())
        .change_user_password("user@example.com", "not-it", "new-password")
        .await
        .unwrap_err();

    assert!(matches!(error, SetPasswordError::WrongCurrentPassword));
}

#[tokio::test]
async fn changing_with_the_right_current_password_works() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/api/user/change-password"))
        .respond_with(ResponseTemplate::new(200))
        .expect(1)
        .mount(&server)
        .await;

    client(server.uri())
        .change_user_password("user@example.com", "old-password", "new-password")
        .await
        .unwrap();
}

#[tokio::test]
async fn the_chosen_password_flag_reads_false_until_it_is_set() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/api/user/has"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "user": { "id": "has", "data": { "passwordSet": true } }
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/api/user/none"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "user": { "id": "none", "data": { "other": 1 } }
        })))
        .mount(&server)
        .await;
    let client = client(server.uri());

    assert!(client.user_has_chosen_password("has").await.unwrap());
    assert!(!client.user_has_chosen_password("none").await.unwrap());
}

#[tokio::test]
async fn an_older_password_change_counts_as_a_chosen_password() {
    let server = MockServer::start().await;
    for (id, created, updated) in [
        // Set while the account was made: the random one.
        ("fresh", 1_000_000_i64, 1_000_500_i64),
        // Changed a day later: a password of their own, flag or not.
        ("old", 1_000_000_i64, 1_000_000_i64 + 86_400_000),
    ] {
        Mock::given(method("GET"))
            .and(path(format!("/api/user/{id}")))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "user": { "id": id, "insertInstant": created, "passwordLastUpdateInstant": updated }
            })))
            .mount(&server)
            .await;
    }
    let client = client(server.uri());

    assert!(!client.user_has_chosen_password("fresh").await.unwrap());
    assert!(client.user_has_chosen_password("old").await.unwrap());
}

#[tokio::test]
async fn revoking_a_users_sessions_asks_for_all_their_refresh_tokens() {
    let server = MockServer::start().await;
    Mock::given(method("DELETE"))
        .and(path("/api/jwt/refresh"))
        .and(wiremock::matchers::query_param("userId", "user-1"))
        .respond_with(ResponseTemplate::new(200))
        .expect(1)
        .mount(&server)
        .await;

    client(server.uri())
        .revoke_user_refresh_tokens("user-1")
        .await
        .unwrap();
}

#[tokio::test]
async fn statuses_that_follow_a_right_password_get_the_wrong_password_refusal() {
    // 203 password must change, 213 locked by login rules, 242 second factor.
    // A distinct answer would show which accounts exist.
    for status in [203_u16, 213, 242] {
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/api/login"))
            .respond_with(ResponseTemplate::new(status).set_body_json(json!({})))
            .mount(&server)
            .await;

        assert!(
            matches!(
                client(server.uri())
                    .password_login("user@example.com", "right-password")
                    .await,
                Err(FusionAuthClientError::IncorrectCode)
            ),
            "{status}"
        );
    }
}
