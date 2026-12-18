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
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "user": { "id": "user-id" } })))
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
