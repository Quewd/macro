use super::*;
use crate::api::internal::fusionauth_fixture;
use axum::extract::{self, FromRequestParts};
use axum::http::Request;
use url::Url;

#[tokio::test]
async fn removing_a_deleted_users_link_succeeds() {
    let (_server, auth_client) = fusionauth_fixture::without_user("deleted-user").await;

    let response = remove_link(
        &auth_client,
        &Connected(false),
        "deleted-user",
        "inbox@quewd.com",
        fusionauth_fixture::GMAIL_IDP_NAME,
    )
    .await
    .expect("a deleted user has no link left to remove");

    assert_eq!(response.status(), StatusCode::OK);
}

#[tokio::test]
async fn it_deserializes_linked_email_query_param() {
    let mut url: Url = "https://test.com".parse().unwrap();
    url.query_pairs_mut()
        .append_pair("fusionauth_user_id", "fa-user-1")
        .append_pair("linked_email", "gabtest1@quewd.com")
        .append_pair("idp_name", "google_gmail");

    let (mut parts, ()) = Request::builder()
        .uri(url.as_str())
        .body(())
        .unwrap()
        .into_parts();

    let extract::Query(params) =
        extract::Query::<RemoveLinkQueryParams>::from_request_parts(&mut parts, &())
            .await
            .expect("query params should deserialize");

    assert_eq!(params.fusionauth_user_id, "fa-user-1");
    assert_eq!(params.linked_email, "gabtest1@quewd.com");
    assert_eq!(params.idp_name, "google_gmail");
}

struct Connected(bool);

impl GoogleGrantUse for Connected {
    async fn still_connected(&self, _email: &str) -> anyhow::Result<bool> {
        Ok(self.0)
    }
}

/// A FusionAuth whose user holds one Gmail link, and a Google that counts revocations.
async fn one_gmail_link() -> (wiremock::MockServer, FusionAuthClient) {
    use serde_json::json;
    use wiremock::matchers::{method, path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/api/identity-provider/search"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "identityProviders": [{ "id": "gmail-idp", "name": fusionauth_fixture::GMAIL_IDP_NAME }],
            "total": 1
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/api/identity-provider/link"))
        .and(query_param("userId", "fa-user"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "identityProviderLinks": [{
                "displayName": "inbox@example.com",
                "identityProviderId": "gmail-idp",
                "identityProviderName": fusionauth_fixture::GMAIL_IDP_NAME,
                "identityProviderType": "Google",
                "identityProviderUserId": "google-user",
                "insertInstant": 0,
                "lastLoginInstant": 0,
                "tenantId": "tenant",
                "token": "refresh-token",
                "userId": "fa-user"
            }]
        })))
        .mount(&server)
        .await;
    Mock::given(method("DELETE"))
        .and(path("/api/identity-provider/link"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/google/revoke"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&server)
        .await;
    let client = FusionAuthClient::new(
        "api-key".into(),
        "application-id".into(),
        "client-secret".into(),
        server.uri(),
        "http://localhost/callback".into(),
        "google-client-id".into(),
        "google-client-secret".into(),
    )
    .with_google_oauth_urls(
        format!("{}/google/token", server.uri()),
        format!("{}/google/revoke", server.uri()),
    );
    (server, client)
}

async fn revocations(server: &wiremock::MockServer) -> usize {
    server
        .received_requests()
        .await
        .unwrap_or_default()
        .iter()
        .filter(|request| request.url.path() == "/google/revoke")
        .count()
}

#[tokio::test]
async fn removing_the_last_inbox_on_a_google_account_revokes_its_grant() {
    let (server, auth_client) = one_gmail_link().await;

    let response = remove_link(
        &auth_client,
        &Connected(false),
        "fa-user",
        "inbox@example.com",
        fusionauth_fixture::GMAIL_IDP_NAME,
    )
    .await
    .expect("the link is removed");

    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(revocations(&server).await, 1);
}

#[tokio::test]
async fn a_grant_another_inbox_still_uses_is_kept() {
    let (server, auth_client) = one_gmail_link().await;

    remove_link(
        &auth_client,
        &Connected(true),
        "fa-user",
        "inbox@example.com",
        fusionauth_fixture::GMAIL_IDP_NAME,
    )
    .await
    .expect("the link is removed");

    assert_eq!(revocations(&server).await, 0);
}
