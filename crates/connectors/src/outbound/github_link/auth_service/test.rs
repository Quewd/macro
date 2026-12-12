//! Availability asks the authentication service, which holds the GitHub
//! OAuth app, instead of reading credentials from this host's environment.

use super::*;
use crate::domain::ports::AvailabilityReader;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

async fn auth_service(answer: ResponseTemplate, calls: u64) -> MockServer {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/internal/github_link_available"))
        .respond_with(answer)
        .expect(calls)
        .mount(&server)
        .await;
    server
}

fn availability(server: &MockServer, apps: bool) -> DeploymentAvailability {
    DeploymentAvailability::new(
        apps,
        AuthServiceClient::new("internal-key".to_owned(), server.uri()),
    )
}

#[tokio::test]
async fn github_is_offered_when_the_authentication_service_can_link_it() {
    let server = auth_service(
        ResponseTemplate::new(200).set_body_json(serde_json::json!({ "available": true })),
        1,
    )
    .await;
    let reader = availability(&server, false);

    let first = reader.availability().await;
    let second = reader.availability().await;

    assert_eq!(
        first,
        Availability {
            apps: false,
            github: true
        }
    );
    // The answer is kept for a while: the page asks on every visit.
    assert_eq!(second, first);
}

#[tokio::test]
async fn github_is_not_offered_when_the_authentication_service_cannot_link_it() {
    let server = auth_service(
        ResponseTemplate::new(200).set_body_json(serde_json::json!({ "available": false })),
        1,
    )
    .await;

    let read = availability(&server, true).availability().await;

    assert_eq!(
        read,
        Availability {
            apps: true,
            github: false
        }
    );
}

#[tokio::test]
async fn an_unreachable_authentication_service_offers_no_github() {
    let server = auth_service(ResponseTemplate::new(503), 2).await;
    let reader = availability(&server, true);

    assert!(!reader.availability().await.github);
    // A failure is not kept: the next read asks again.
    assert!(!reader.availability().await.github);
}
