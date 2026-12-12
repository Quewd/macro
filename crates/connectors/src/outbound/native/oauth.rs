//! RMCP-backed OAuth adapter for remote MCP servers.

use crate::outbound::guarded_http::McpHttp;
use crate::outbound::native::models::{MacroUserIdStr, McpServerRecord, OAuthClientMetadata};
use crate::outbound::native::ports::{
    McpServerHttp, McpServerStore, OAuthClient, OAuthStateStore, PendingAuth,
};
#[cfg(feature = "providers")]
use crate::outbound::native::provider_registry::PreRegisteredProviders;
use mcp_toolset::MCP_CLIENT_NAME;
use quewd_user_id::cowlike::CowLike;
use rmcp::transport::auth::{
    AuthError, AuthorizationManager, AuthorizationMetadata, AuthorizationMetadataSource,
    CredentialStore as _, InMemoryCredentialStore, InMemoryStateStore, OAuthClientConfig,
    StateStore as _, StoredAuthorizationState,
};

/// Drives the OAuth authorization-code flow, storing ephemeral state in an
/// [`OAuthStateStore`] and persisting credentials to a [`McpServerStore`].
pub struct OAuthService<S, R> {
    server_store: S,
    state_store: R,
    client_metadata: OAuthClientMetadata,
    http: McpHttp,
    #[cfg(feature = "providers")]
    pre_registered: PreRegisteredProviders,
}

/// Whether `body` (plain JSON or a server-sent event stream) holds a
/// JSON-RPC response with a `result`.
fn answers_initialize(body: &str) -> bool {
    let has_result = |text: &str| {
        serde_json::from_str::<serde_json::Value>(text)
            .is_ok_and(|message| message.get("result").is_some())
    };
    has_result(body.trim())
        || body
            .lines()
            .filter_map(|line| line.strip_prefix("data:"))
            .any(|data| has_result(data.trim()))
}

impl<S, R> OAuthService<S, R> {
    /// Create a new OAuth service with pre-registered provider credentials.
    #[cfg(feature = "providers")]
    pub fn new(
        server_store: S,
        state_store: R,
        client_metadata: OAuthClientMetadata,
        http: McpHttp,
        pre_registered: PreRegisteredProviders,
    ) -> Self {
        Self {
            server_store,
            state_store,
            client_metadata,
            http,
            pre_registered,
        }
    }

    /// Create a new OAuth service without pre-registered providers.
    #[cfg(not(feature = "providers"))]
    pub fn new(
        server_store: S,
        state_store: R,
        client_metadata: OAuthClientMetadata,
        http: McpHttp,
    ) -> Self {
        Self {
            server_store,
            state_store,
            client_metadata,
            http,
        }
    }
}

/// Resolved client configuration for an OAuth flow.
struct ResolvedClient {
    client_id: String,
    client_secret: Option<String>,
    scopes: Vec<String>,
}

fn supports_client_id_metadata(metadata: &AuthorizationMetadata) -> bool {
    metadata
        .additional_fields
        .get("client_id_metadata_document_supported")
        .and_then(serde_json::Value::as_bool)
        .unwrap_or(false)
}

/// Whether vendors can fetch `client_id` as Quewd's client metadata: a
/// public HTTPS URL. A local stack's (`https://localhost:8090/...`) is not,
/// and signs in through dynamic registration instead.
fn is_valid_client_metadata_url(client_id: &str) -> bool {
    reqwest::Url::parse(client_id).ok().is_some_and(|url| {
        url.scheme() == "https" && url.path() != "/" && url.host().is_some_and(is_public_host)
    })
}

fn is_public_host(host: url::Host<&str>) -> bool {
    match host {
        url::Host::Domain(domain) => {
            let domain = domain.trim_end_matches('.').to_ascii_lowercase();
            domain != "localhost" && !domain.ends_with(".localhost") && !domain.ends_with(".local")
        }
        url::Host::Ipv4(address) => {
            !(address.is_loopback()
                || address.is_private()
                || address.is_link_local()
                || address.is_unspecified())
        }
        url::Host::Ipv6(address) => !(address.is_loopback() || address.is_unspecified()),
    }
}

impl<S, R> OAuthService<S, R> {
    fn configure_cimd_client(
        &self,
        auth_manager: &mut AuthorizationManager,
        scopes: Vec<String>,
    ) -> anyhow::Result<ResolvedClient> {
        let client_id = self.client_metadata.client_id().to_string();
        let config = OAuthClientConfig::new(client_id.clone(), self.client_metadata.redirect_uri())
            .with_scopes(scopes.clone());
        auth_manager.configure_client(config)?;

        tracing::info!(%client_id, "using OAuth Client ID Metadata Document");
        Ok(ResolvedClient {
            client_id,
            client_secret: None,
            scopes,
        })
    }

    async fn register_dcr_client(
        &self,
        auth_manager: &mut AuthorizationManager,
        scopes: Vec<String>,
    ) -> anyhow::Result<ResolvedClient> {
        let scope_refs: Vec<&str> = scopes.iter().map(String::as_str).collect();
        let config = auth_manager
            .register_client(
                MCP_CLIENT_NAME,
                self.client_metadata.redirect_uri(),
                &scope_refs,
            )
            .await?;

        Ok(ResolvedClient {
            client_id: config.client_id,
            client_secret: config.client_secret,
            scopes,
        })
    }

    async fn resolve_dynamic_client(
        &self,
        auth_manager: &mut AuthorizationManager,
        supports_client_metadata: bool,
        scopes: Vec<String>,
    ) -> anyhow::Result<ResolvedClient> {
        if supports_client_metadata
            && is_valid_client_metadata_url(self.client_metadata.client_id())
        {
            return self.configure_cimd_client(auth_manager, scopes);
        }

        if supports_client_metadata {
            tracing::warn!(
                client_id = self.client_metadata.client_id(),
                "authorization server supports CIMD but Quewd's metadata URL is not a valid public HTTPS URL; falling back to DCR"
            );
        }

        self.register_dcr_client(auth_manager, scopes).await
    }

    #[cfg(feature = "providers")]
    async fn resolve_client_config(
        &self,
        server_url: &str,
        auth_manager: &mut AuthorizationManager,
        supports_client_metadata: bool,
    ) -> anyhow::Result<ResolvedClient> {
        if let Some(creds) = self.pre_registered.get(server_url) {
            let config = OAuthClientConfig::new(
                creds.client_id.clone(),
                self.client_metadata.redirect_uri(),
            )
            .with_client_secret(creds.client_secret.clone())
            .with_scopes(creds.scopes.clone());
            auth_manager.configure_client(config)?;
            return Ok(ResolvedClient {
                client_id: creds.client_id,
                client_secret: Some(creds.client_secret),
                scopes: creds.scopes,
            });
        }

        let defaults = crate::outbound::native::provider_registry::dcr_default_scopes(server_url);
        let default_refs: Vec<&str> = defaults.iter().map(String::as_str).collect();
        let scopes = auth_manager.select_scopes(None, &default_refs);
        self.resolve_dynamic_client(auth_manager, supports_client_metadata, scopes)
            .await
    }

    #[cfg(not(feature = "providers"))]
    async fn resolve_client_config(
        &self,
        _server_url: &str,
        auth_manager: &mut AuthorizationManager,
        supports_client_metadata: bool,
    ) -> anyhow::Result<ResolvedClient> {
        let scopes = auth_manager.select_scopes(None, &[]);
        self.resolve_dynamic_client(auth_manager, supports_client_metadata, scopes)
            .await
    }
}

impl<S, R> OAuthService<S, R> {
    /// Whether `server_url` answers an anonymous MCP `initialize` with a
    /// result. Refused (401, 403), a JSON-RPC error or unreachable counts as
    /// no. Servers that refuse only later calls (`tools/list`) still read as
    /// open here; their calls then fail with the server's own error.
    async fn takes_anonymous_requests(&self, server_url: &str) -> bool {
        let Ok(url) = url::Url::parse(server_url) else {
            return false;
        };
        if self.http.check_url(&url).is_err() {
            return false;
        }
        let initialize = serde_json::json!({
            "jsonrpc": "2.0",
            "id": 0,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": MCP_CLIENT_NAME, "version": "1"},
            },
        });
        match self
            .http
            .transport()
            .post(url)
            .header("accept", "application/json, text/event-stream")
            .json(&initialize)
            .timeout(std::time::Duration::from_secs(10))
            .send()
            .await
        {
            Ok(response) if response.status().is_success() => response
                .text()
                .await
                .is_ok_and(|body| answers_initialize(&body)),
            Ok(_) | Err(_) => false,
        }
    }
}

impl<S, R> OAuthClient for OAuthService<S, R>
where
    S: McpServerStore,
    R: OAuthStateStore,
    anyhow::Error: From<S::Err>,
{
    #[tracing::instrument(skip_all, err)]
    async fn start_authorization(
        &self,
        user_id: &MacroUserIdStr<'static>,
        server_url: &str,
        server_name: &str,
    ) -> anyhow::Result<String> {
        let mut auth_manager = self.http.authorization_manager(server_url).await?;
        let resolution = auth_manager.resolve_metadata().await?;
        // No OAuth metadata published: only the legacy default endpoints are
        // left, which a server that takes anonymous requests never serves.
        if resolution.source == AuthorizationMetadataSource::LegacyEndpointFallback
            && self.takes_anonymous_requests(server_url).await
        {
            return Err(AuthError::NoAuthorizationSupport.into());
        }
        let metadata = resolution.metadata;
        let supports_client_metadata = supports_client_id_metadata(&metadata);
        auth_manager.set_metadata(metadata);

        let in_memory_state = InMemoryStateStore::new();
        auth_manager.set_state_store(in_memory_state.clone());
        auth_manager.set_credential_store(InMemoryCredentialStore::new());

        let resolved = self
            .resolve_client_config(server_url, &mut auth_manager, supports_client_metadata)
            .await?;

        let scope_refs: Vec<&str> = resolved.scopes.iter().map(String::as_str).collect();
        let auth_url = auth_manager.get_authorization_url(&scope_refs).await?;
        let csrf_token = extract_state_param(&auth_url)?;

        let pkce_state = in_memory_state
            .load(&csrf_token)
            .await?
            .ok_or_else(|| anyhow::anyhow!("PKCE state not found after generating auth URL"))?;

        let pending = PendingAuth {
            pkce_verifier: pkce_state.pkce_verifier,
            client_id: resolved.client_id,
            client_secret: resolved.client_secret,
            user_id: user_id.as_ref().to_string(),
            server_url: server_url.to_string(),
            server_name: server_name.to_string(),
        };
        self.state_store.save(&csrf_token, pending).await?;

        tracing::info!(
            csrf_token,
            redirect_uri = self.client_metadata.redirect_uri(),
            "stored pending OAuth state"
        );
        Ok(auth_url)
    }

    #[tracing::instrument(skip_all, err)]
    async fn exchange_authorization_code(
        &self,
        code: &str,
        state: &str,
    ) -> anyhow::Result<McpServerRecord> {
        let pending = self
            .state_store
            .take(state)
            .await?
            .ok_or_else(|| anyhow::anyhow!("no pending authorization for state"))?;

        let mut auth_manager = self.http.authorization_manager(&pending.server_url).await?;
        let metadata = auth_manager.resolve_metadata().await?.metadata;
        auth_manager.set_metadata(metadata);

        let pkce_state = StoredAuthorizationState::new(
            &oauth2::PkceCodeVerifier::new(pending.pkce_verifier),
            &oauth2::CsrfToken::new(state.to_string()),
        );
        let in_memory_state = InMemoryStateStore::new();
        in_memory_state.save(state, pkce_state).await?;
        auth_manager.set_state_store(in_memory_state);

        let credential_store = InMemoryCredentialStore::new();
        auth_manager.set_credential_store(credential_store.clone());

        let mut client_config =
            OAuthClientConfig::new(pending.client_id, self.client_metadata.redirect_uri());
        if let Some(secret) = pending.client_secret {
            client_config = client_config.with_client_secret(secret);
        }
        auth_manager.configure_client(client_config)?;

        auth_manager
            .exchange_code_for_token(code, state)
            .await
            .inspect_err(|e| tracing::error!(error = ?e, "exchange_code_for_token failed"))?;

        let credentials = credential_store
            .load()
            .await
            .inspect_err(|e| tracing::error!(error = ?e, "credential store load failed"))?
            .ok_or_else(|| anyhow::anyhow!("credentials missing after token exchange"))?;

        let user_id = MacroUserIdStr::parse_from_str(&pending.user_id)
            .map_err(|e| anyhow::anyhow!("invalid user_id in pending context: {e}"))?
            .into_owned();

        let record = McpServerRecord {
            user_id,
            url: pending.server_url,
            server_name: pending.server_name,
            credentials: Some(credentials.clone()),
            enabled: true,
        };

        self.server_store
            .save(&record)
            .await
            .inspect_err(|e| tracing::error!(error = ?e, "server store save failed"))
            .map_err(anyhow::Error::from)?;

        tracing::info!("OAuth flow completed successfully");
        Ok(record)
    }
}

#[tracing::instrument(err)]
fn extract_state_param(url: &str) -> anyhow::Result<String> {
    reqwest::Url::parse(url)?
        .query_pairs()
        .find(|(key, _)| key == "state")
        .map(|(_, value)| value.into_owned())
        .ok_or_else(|| anyhow::anyhow!("missing state parameter in authorization URL"))
}

#[cfg(test)]
mod test;
