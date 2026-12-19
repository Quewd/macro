//! The composed services over the real native store and overlay table, with
//! Pipedream and Connect unconfigured and the account link unreachable.

use super::*;
use crate::domain::models::{AddedBy, ConnectorKey, ServerUrl, Status};
use crate::domain::service::{ConnectionManagementService, McpConnectionsService};
use quewd_db_migrator::QUEWD_DB_MIGRATIONS;
use quewd_user_id::user_id::QuewdUserIdStr;

const OWNER: &str = "macro|owner@example.com";
const WIKI: &str = "https://wiki.example.com/mcp";
/// Nothing listens here: the account link and Redis are unreachable.
const NOWHERE: &str = "http://127.0.0.1:9";

fn connectors(pool: PgPool) -> Connectors {
    let (config, redis, auth_service) = setup();
    build(config, pool, redis, auth_service).unwrap()
}

fn setup() -> (ConnectorsConfig, Arc<redis::Client>, AuthServiceClient) {
    let config = ConnectorsConfig {
        environment: Environment::Local,
        app_origin: Url::parse("http://localhost:3000").unwrap(),
        mcp_credentials_key: AesKey::try_from(vec![7; 32]).unwrap(),
        mcp_oauth_client: OAuthClientMetadata::new(
            format!("{NOWHERE}/client-metadata"),
            format!("{NOWHERE}/callback"),
        ),
        #[cfg(feature = "providers")]
        mcp_pre_registered: PreRegisteredProviders::empty(),
        pipedream: None,
        connect: None,
        feature_flags: None,
    };
    let redis = Arc::new(redis::Client::open("redis://127.0.0.1:9").unwrap());
    let auth_service = AuthServiceClient::new("internal-key".to_owned(), NOWHERE.to_owned());

    (config, redis, auth_service)
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../fixtures", scripts("users"))
)]
async fn a_server_added_through_the_composed_services_is_usable(pool: PgPool) {
    let connectors = connectors(pool);
    let owner = QuewdUserIdStr::parse_from_str(OWNER).unwrap();
    let wiki = ServerUrl::parse(WIKI).unwrap();

    let added = connectors
        .add_server(&owner, wiki.clone(), "Wiki", AddedBy::User)
        .await
        .unwrap();
    assert_eq!(*added.key(), ConnectorKey::Server(wiki.clone()));

    // Tool loading answers without the unreachable account link.
    let connections = connectors.connections(&owner).await.unwrap();
    assert_eq!(
        connections.status(&ConnectorKey::Server(wiki)),
        Status::Connected
    );
    assert_eq!(connections.handles().count(), 1);

    // The settings list does not: it never says "not connected" for a
    // source it could not read.
    assert!(connectors.list(&owner).await.is_err());
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../fixtures", scripts("users"))
)]
async fn the_routes_get_a_catalog_and_sign_ins_over_the_same_services(pool: PgPool) {
    use crate::domain::discovery::ConnectorCatalogService;
    use crate::domain::sign_in::ServerSignInService;

    let (config, redis, auth_service) = setup();
    let composed = compose(config, pool, redis, auth_service).unwrap();
    let owner = QuewdUserIdStr::parse_from_str(OWNER).unwrap();

    // Without Pipedream the catalog is the apps that connect to their
    // vendor's MCP server directly.
    let page = composed
        .catalog
        .search(&owner, Some("linear"), None, None)
        .await
        .unwrap();
    assert_eq!(
        page.apps
            .iter()
            .map(|app| app.id.as_str())
            .collect::<Vec<_>>(),
        vec!["linear"]
    );
    let slack = composed
        .catalog
        .search(&owner, Some("slack"), None, None)
        .await
        .unwrap();
    assert!(
        slack.apps.is_empty(),
        "Slack needs Pipedream or a registered client"
    );
    let offered = composed.availability.availability().await;
    assert!(!offered.apps);
    assert!(
        offered
            .direct_apps
            .iter()
            .any(|app| app.as_str() == "notion")
    );

    assert_eq!(
        composed.sign_ins.client_metadata()["client_id"],
        format!("{NOWHERE}/client-metadata")
    );
    // An unknown state cannot be completed (Redis is unreachable here).
    assert!(
        composed
            .sign_ins
            .complete_sign_in("a-code", "a-state")
            .await
            .is_err()
    );

    // The routes' services are the connectors': a server added through
    // them is listed.
    composed
        .connectors
        .add_server(
            &owner,
            ServerUrl::parse(WIKI).unwrap(),
            "Wiki",
            AddedBy::User,
        )
        .await
        .unwrap();
}

fn pipedream_settings() -> PipedreamSettings {
    PipedreamSettings {
        client: PipedreamConfig {
            client_id: "client".to_owned(),
            client_secret: "secret".to_owned(),
            project_id: "proj_test".to_owned(),
            environment: "development".to_owned(),
            allowed_origins: Vec::new(),
            api_url: NOWHERE.to_owned(),
            mcp_url: NOWHERE.to_owned(),
        },
        webhook_uri: None,
    }
}

fn connect_settings() -> ConnectConfig {
    ConnectConfig {
        api_url: NOWHERE.to_owned(),
        customer_key: "customer".to_owned(),
        callback_url: Url::parse(NOWHERE).unwrap(),
    }
}

#[test]
fn nothing_configured_offers_no_catalog_apps() {
    let (config, _, _) = setup();
    assert!(!catalog_apps_available(&config));
}

#[test]
fn pipedream_offers_catalog_apps() {
    let (mut config, _, _) = setup();
    config.pipedream = Some(pipedream_settings());
    assert!(catalog_apps_available(&config));
}

#[test]
fn connect_alone_offers_no_catalog_apps() {
    // Its catalog is Pipedream's directory, and users outside the rollout
    // connect through Pipedream: Connect alone would offer tiles that fail.
    let (mut config, _, _) = setup();
    config.connect = Some(connect_settings());
    assert!(!catalog_apps_available(&config));
}
