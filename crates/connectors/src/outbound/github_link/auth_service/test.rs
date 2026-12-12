//! Availability asks the authentication service, which holds the GitHub
//! OAuth app, instead of reading credentials from this host's environment.

use super::*;
use crate::domain::models::ConnectorId;
use crate::domain::ports::{AvailabilityReader, DirectApps};
use std::sync::Arc;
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

struct Direct(Vec<&'static str>);

#[async_trait::async_trait]
impl DirectApps for Direct {
    async fn direct_apps(&self) -> Result<Vec<ConnectorId>, Report> {
        Ok(self
            .0
            .iter()
            .map(|slug| ConnectorId::parse(slug).unwrap())
            .collect())
    }
}

fn availability(server: &MockServer, apps: bool) -> DeploymentAvailability {
    DeploymentAvailability::new(
        apps,
        AuthServiceClient::new("internal-key".to_owned(), server.uri()),
        Arc::new(Direct(Vec::new())),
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
            github: true,
            direct_apps: Vec::new(),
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
            github: false,
            direct_apps: Vec::new(),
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

#[tokio::test]
async fn apps_that_connect_directly_are_offered_without_pipedream() {
    let server = auth_service(
        ResponseTemplate::new(200).set_body_json(serde_json::json!({ "available": false })),
        1,
    )
    .await;
    let reader = DeploymentAvailability::new(
        false,
        AuthServiceClient::new("internal-key".to_owned(), server.uri()),
        Arc::new(Direct(vec!["linear", "notion"])),
    );

    let read = reader.availability().await;

    assert!(!read.apps);
    assert_eq!(
        read.direct_apps,
        vec![
            ConnectorId::parse("linear").unwrap(),
            ConnectorId::parse("notion").unwrap()
        ]
    );
}
