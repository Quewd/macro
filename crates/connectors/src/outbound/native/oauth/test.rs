use super::*;
use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, HeaderValue, StatusCode, header::WWW_AUTHENTICATE},
    routing::{get, post},
};
use rmcp::transport::auth::AuthError;
use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
};

const CLIENT_METADATA_URL: &str =
    "https://document-cognition.quewd.com/mcp/servers/auth/client-metadata";
const REDIRECT_URI: &str = "https://document-cognition.quewd.com/mcp/servers/auth/callback";

#[derive(Clone, Default)]
struct FakeServerStore;

impl McpServerStore for FakeServerStore {
    type Err = anyhow::Error;

    async fn save(&self, _record: &McpServerRecord) -> Result<(), Self::Err> {
        Ok(())
    }

    async fn load(
        &self,
        _user_id: &MacroUserIdStr<'static>,
        _server_url: &str,
    ) -> Result<Option<McpServerRecord>, Self::Err> {
        Ok(None)
    }

    async fn delete(
        &self,
        _user_id: &MacroUserIdStr<'static>,
        _server_url: &str,
    ) -> Result<(), Self::Err> {
        Ok(())
    }

    async fn clear_credentials(
        &self,
        _user_id: &MacroUserIdStr<'static>,
        _server_url: &str,
    ) -> Result<(), Self::Err> {
        Ok(())
    }

    async fn list(
        &self,
        _user_id: &MacroUserIdStr<'static>,
    ) -> Result<Vec<McpServerRecord>, Self::Err> {
        Ok(Vec::new())
    }
}

#[derive(Clone, Default)]
struct FakeStateStore {
    pending: Arc<Mutex<HashMap<String, PendingAuth>>>,
}

impl OAuthStateStore for FakeStateStore {
    async fn save(&self, csrf_token: &str, pending: PendingAuth) -> anyhow::Result<()> {
        self.pending
            .lock()
            .expect("state mutex is not poisoned")
            .insert(csrf_token.to_string(), pending);
        Ok(())
    }

    async fn take(&self, csrf_token: &str) -> anyhow::Result<Option<PendingAuth>> {
        Ok(self
            .pending
            .lock()
            .expect("state mutex is not poisoned")
            .remove(csrf_token))
    }
}

#[derive(Clone)]
struct MockAuthorizationServer {
    base_url: String,
    supports_client_metadata: bool,
    registrations: Arc<AtomicUsize>,
}

async fn protected_resource(
    State(state): State<MockAuthorizationServer>,
) -> (StatusCode, HeaderMap) {
    let mut headers = HeaderMap::new();
    headers.insert(
        WWW_AUTHENTICATE,
        HeaderValue::from_str(&format!(
            "Bearer resource_metadata=\"{}/.well-known/oauth-protected-resource/mcp\"",
            state.base_url
        ))
        .expect("valid challenge"),
    );
    (StatusCode::UNAUTHORIZED, headers)
}

async fn protected_resource_metadata(
    State(state): State<MockAuthorizationServer>,
) -> Json<serde_json::Value> {
    Json(serde_json::json!({
        "resource": format!("{}/mcp", state.base_url),
        "authorization_servers": [state.base_url],
        "scopes_supported": ["read"],
    }))
}

async fn authorization_server_metadata(
    State(state): State<MockAuthorizationServer>,
) -> Json<serde_json::Value> {
    Json(serde_json::json!({
        "issuer": state.base_url,
        "authorization_endpoint": format!("{}/authorize", state.base_url),
        "token_endpoint": format!("{}/token", state.base_url),
        "registration_endpoint": format!("{}/register", state.base_url),
        "response_types_supported": ["code"],
        "code_challenge_methods_supported": ["S256"],
        "client_id_metadata_document_supported": state.supports_client_metadata,
    }))
}

async fn register_client(
    State(state): State<MockAuthorizationServer>,
) -> (StatusCode, Json<serde_json::Value>) {
    state.registrations.fetch_add(1, Ordering::SeqCst);
    (
        StatusCode::CREATED,
        Json(serde_json::json!({
            "client_id": "dcr-client-id",
            "client_name": "Quewd",
            "redirect_uris": [REDIRECT_URI],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
        })),
    )
}

async fn spawn_authorization_server(
    supports_client_metadata: bool,
) -> (String, Arc<AtomicUsize>, tokio::task::JoinHandle<()>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind mock authorization server");
    let base_url = format!(
        "http://{}",
        listener.local_addr().expect("mock server address")
    );
    let registrations = Arc::new(AtomicUsize::new(0));
    let state = MockAuthorizationServer {
        base_url: base_url.clone(),
        supports_client_metadata,
        registrations: registrations.clone(),
    };
    let app = Router::new()
        .route("/mcp", get(protected_resource))
        .route(
            "/.well-known/oauth-protected-resource/mcp",
            get(protected_resource_metadata),
        )
        .route(
            "/.well-known/oauth-authorization-server",
            get(authorization_server_metadata),
        )
        .route("/register", post(register_client))
        .with_state(state);
    let task = tokio::spawn(async move {
        axum::serve(listener, app)
            .await
            .expect("mock authorization server runs");
    });

    (base_url, registrations, task)
}

fn oauth_service() -> OAuthService<FakeServerStore, FakeStateStore> {
    OAuthService::new(
        FakeServerStore,
        FakeStateStore::default(),
        OAuthClientMetadata::new(CLIENT_METADATA_URL.to_string(), REDIRECT_URI.to_string()),
        McpHttp::new(crate::outbound::guarded_http::AddressPolicy::AnyAddress).unwrap(),
        PreRegisteredProviders::empty(),
    )
}

fn test_user_id() -> MacroUserIdStr<'static> {
    MacroUserIdStr::parse_from_str("macro|test@example.com")
        .expect("valid test user id")
        .into_owned()
}

fn query_parameter(url: &str, key: &str) -> Option<String> {
    reqwest::Url::parse(url)
        .expect("valid authorization URL")
        .query_pairs()
        .find(|(candidate, _)| candidate == key)
        .map(|(_, value)| value.into_owned())
}

#[tokio::test]
async fn cimd_capability_uses_metadata_url_without_dynamic_registration() {
    let (base_url, registrations, server_task) = spawn_authorization_server(true).await;
    let server_url = format!("{base_url}/mcp");

    let authorization_url = oauth_service()
        .start_authorization(&test_user_id(), &server_url, "Test server")
        .await
        .expect("CIMD authorization starts");

    assert_eq!(
        query_parameter(&authorization_url, "client_id").as_deref(),
        Some(CLIENT_METADATA_URL)
    );
    assert_eq!(
        query_parameter(&authorization_url, "redirect_uri").as_deref(),
        Some(REDIRECT_URI)
    );
    assert_eq!(registrations.load(Ordering::SeqCst), 0);
    server_task.abort();
}

#[tokio::test]
async fn dcr_remains_the_fallback_when_cimd_is_not_supported() {
    let (base_url, registrations, server_task) = spawn_authorization_server(false).await;
    let server_url = format!("{base_url}/mcp");

    let authorization_url = oauth_service()
        .start_authorization(&test_user_id(), &server_url, "Test server")
        .await
        .expect("DCR authorization starts");

    assert_eq!(
        query_parameter(&authorization_url, "client_id").as_deref(),
        Some("dcr-client-id")
    );
    assert_eq!(registrations.load(Ordering::SeqCst), 1);
    server_task.abort();
}

/// Vendors fetch Quewd's client metadata from its URL, so only a public
/// HTTPS one counts; a local stack's signs in by dynamic registration.
#[test]
fn only_a_public_https_metadata_url_is_used() {
    for public in [
        "https://app.quewd.com/cognition/mcp/servers/auth/client-metadata",
        "https://93.184.216.34/client-metadata",
    ] {
        assert!(is_valid_client_metadata_url(public), "{public}");
    }
    for local in [
        "https://localhost:8090/cognition/mcp/servers/auth/client-metadata",
        "https://app.localhost/client-metadata",
        "https://mac.local/client-metadata",
        "https://127.0.0.1/client-metadata",
        "https://10.0.0.2/client-metadata",
        "https://[::1]/client-metadata",
        "http://app.quewd.com/client-metadata",
        "https://app.quewd.com/",
    ] {
        assert!(!is_valid_client_metadata_url(local), "{local}");
    }
}

/// A server that publishes no OAuth metadata and answers anonymous requests
/// (DeepWiki's) has nothing to sign in to: starting a sign-in says so,
/// rather than registering at the legacy `/register` it never served.
#[tokio::test]
async fn a_server_that_takes_anonymous_requests_offers_no_sign_in() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind open server");
    let base_url = format!("http://{}", listener.local_addr().expect("address"));
    let app = Router::new().route(
        "/mcp",
        post(|| async { Json(serde_json::json!({"jsonrpc": "2.0", "id": 1, "result": {}})) }),
    );
    let task = tokio::spawn(async move {
        axum::serve(listener, app).await.expect("open server runs");
    });

    let error = oauth_service()
        .start_authorization(&test_user_id(), &format!("{base_url}/mcp"), "Open")
        .await
        .expect_err("no sign-in to start");

    assert!(
        error.chain().any(|cause| matches!(
            cause.downcast_ref::<AuthError>(),
            Some(AuthError::NoAuthorizationSupport)
        )),
        "{error:?}"
    );
    task.abort();
}

/// A server with no metadata that still refuses anonymous requests keeps
/// the legacy default endpoints (the 2025-03-26 spec's fallback).
#[tokio::test]
async fn a_server_that_refuses_anonymous_requests_keeps_the_legacy_sign_in() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind legacy server");
    let base_url = format!("http://{}", listener.local_addr().expect("address"));
    let registrations = Arc::new(AtomicUsize::new(0));
    let counted = registrations.clone();
    let app = Router::new()
        .route("/mcp", post(|| async { StatusCode::UNAUTHORIZED }))
        .route(
            "/register",
            post(move || {
                counted.fetch_add(1, Ordering::SeqCst);
                async {
                    (
                        StatusCode::CREATED,
                        Json(serde_json::json!({
                            "client_id": "legacy-client",
                            "redirect_uris": [REDIRECT_URI],
                        })),
                    )
                }
            }),
        );
    let task = tokio::spawn(async move {
        axum::serve(listener, app)
            .await
            .expect("legacy server runs");
    });

    let authorization_url = oauth_service()
        .start_authorization(&test_user_id(), &format!("{base_url}/mcp"), "Legacy")
        .await
        .expect("legacy sign-in starts");

    assert_eq!(
        query_parameter(&authorization_url, "client_id").as_deref(),
        Some("legacy-client")
    );
    assert_eq!(registrations.load(Ordering::SeqCst), 1);
    task.abort();
}

/// A 200 that carries a JSON-RPC error is not an anonymous answer: the
/// server may still want a sign-in, so starting one is not refused as
/// "no sign-in".
#[tokio::test]
async fn a_json_rpc_error_is_not_an_anonymous_answer() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind server");
    let base_url = format!("http://{}", listener.local_addr().expect("address"));
    let app = Router::new().route(
        "/mcp",
        post(|| async {
            Json(serde_json::json!({
                "jsonrpc": "2.0",
                "id": 0,
                "error": {"code": -32001, "message": "authentication required"},
            }))
        }),
    );
    let task = tokio::spawn(async move {
        axum::serve(listener, app).await.expect("server runs");
    });

    let error = oauth_service()
        .start_authorization(&test_user_id(), &format!("{base_url}/mcp"), "Guarded")
        .await
        .expect_err("its legacy /register is not served");

    assert!(
        !error.chain().any(|cause| matches!(
            cause.downcast_ref::<AuthError>(),
            Some(AuthError::NoAuthorizationSupport)
        )),
        "{error:?}"
    );
    task.abort();
}

/// An anonymous answer over SSE (the streamable HTTP transport) counts too.
#[tokio::test]
async fn an_anonymous_answer_over_sse_offers_no_sign_in() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind server");
    let base_url = format!("http://{}", listener.local_addr().expect("address"));
    let app = Router::new().route(
        "/mcp",
        post(|| async {
            (
                [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                "event: message\ndata: {\"jsonrpc\":\"2.0\",\"id\":0,\"result\":{}}\n\n",
            )
        }),
    );
    let task = tokio::spawn(async move {
        axum::serve(listener, app).await.expect("server runs");
    });

    let error = oauth_service()
        .start_authorization(&test_user_id(), &format!("{base_url}/mcp"), "Open")
        .await
        .expect_err("no sign-in to start");

    assert!(
        error.chain().any(|cause| matches!(
            cause.downcast_ref::<AuthError>(),
            Some(AuthError::NoAuthorizationSupport)
        )),
        "{error:?}"
    );
    task.abort();
}
