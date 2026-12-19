//! The native source: MCP servers a user connects to directly by URL, held
//! in `mcp_servers` and dialed with Quewd's own OAuth client.
//!
//! Every row reports the server's address, never an app: whether a URL is an
//! overlaid app's server is the resolver's call (rule 5). GitHub's server is
//! left out, because the account link source owns GitHub, and a row at its
//! address only stores that link's enabled toggle and name.

use crate::domain::models::{AddedBy, ConnectStep, ConnectorId, ConnectorKey, ServerUrl, Upstream};
use crate::domain::ports::{
    GrantState, McpConnection, Source, SourceConnection, SourceKind, SourceRefusal,
};
use crate::outbound::guarded_http::McpHttp;
use crate::outbound::native::models::{
    GITHUB_MCP_SERVER_URL, MacroUserIdStr, McpServer, McpServerRecord,
};
use crate::outbound::native::models::{
    StoredCredentials, api_key_credentials, api_key_header_value,
};
use crate::outbound::native::ports::{
    McpConnector, McpServerHttp as _, McpServerStore, OAuthClient,
};
use crate::outbound::native::server_access::{
    ServerAccess, now_epoch_secs, server_access, unexpired_access_token,
};
use crate::outbound::native::server_directory::{
    self as native_service, AddServerError, ServerDirectory,
};
use oauth2::TokenResponse as _;
use rmcp::transport::auth::AuthError;
use rootcause::Report;
use rootcause::compat::IntoRootcause as _;
use std::sync::Arc;
use url::Url;

#[cfg(test)]
mod test;

/// The servers users connect to directly.
pub(crate) struct NativeSource<S, O> {
    store: Arc<S>,
    oauth: Arc<O>,
    http: McpHttp,
}

impl<S, O> NativeSource<S, O>
where
    S: McpServerStore,
    O: OAuthClient,
    anyhow::Error: From<S::Err>,
{
    /// A source over the `mcp_servers` rows in `store`, signing in through
    /// `oauth` and dialing through `http`.
    pub(crate) fn new(store: Arc<S>, oauth: Arc<O>, http: McpHttp) -> Self {
        Self { store, oauth, http }
    }

    /// Add `url` to the user's servers under `name`, enabled and not yet
    /// signed in to. A URL the user already has, in any spelling, is
    /// returned as it stands: saving over it would wipe its grant.
    ///
    /// An agent may only add a public `https` server
    /// ([`SourceRefusal::NonPublic`]); an empty name is
    /// [`SourceRefusal::EmptyName`].
    #[tracing::instrument(skip(self, user, name), err)]
    pub(crate) async fn add_server(
        &self,
        user: &MacroUserIdStr<'static>,
        url: &ServerUrl,
        name: &str,
        added_by: AddedBy,
    ) -> Result<SourceConnection, Report> {
        if let Some((url, record)) = self
            .rows(user)
            .await?
            .into_iter()
            .find(|(held, _)| held == url)
        {
            return Ok(self.connection(url, record));
        }

        let added_by = match added_by {
            AddedBy::User => native_service::AddedBy::User,
            AddedBy::Agent => native_service::AddedBy::Agent,
        };
        let added = ServerDirectory::new(self.store.clone())
            .add(user.clone(), url.as_str(), name, added_by)
            .await
            .map_err(|error| match error {
                AddServerError::NonPublicDestination(_) => {
                    Report::from(SourceRefusal::NonPublic(url.clone()))
                }
                AddServerError::EmptyName => Report::from(SourceRefusal::EmptyName),
                AddServerError::InvalidUrl(_) => Report::from(error),
                AddServerError::Store(error) => error.into_rootcause(),
            })?;

        Ok(self.connection(url.clone(), added.record().clone()))
    }

    /// Store `api_key` as the access token of the row at `url`, with no
    /// expiry and no refresh token, so the proxy sends it as a bearer.
    #[tracing::instrument(skip_all, err)]
    pub(crate) async fn set_api_key(
        &self,
        user: &MacroUserIdStr<'static>,
        url: &ServerUrl,
        api_key: &str,
        header: Option<&str>,
    ) -> Result<(), Report> {
        let header = header
            .map(|name| http::HeaderName::from_bytes(name.as_bytes()))
            .transpose()?;
        let mut record = self.row(user, &ConnectorKey::Server(url.clone())).await?;
        if self.key_refused(url, api_key, header.as_ref()).await {
            return Err(SourceRefusal::ApiKeyRejected(url.clone()).into());
        }
        record.credentials = Some(api_key_credentials(
            api_key,
            header.as_ref(),
            now_epoch_secs(),
        )?);
        self.save(&record).await
    }

    /// Whether the server answers an MCP `initialize` carrying `api_key` as a
    /// bearer with 401 or 403. Anything else (success, another status, or no
    /// answer) is not a refusal: the key is kept and later calls report the
    /// server's own error.
    async fn key_refused(
        &self,
        url: &ServerUrl,
        api_key: &str,
        header: Option<&http::HeaderName>,
    ) -> bool {
        let Ok(parsed) = Url::parse(url.as_str()) else {
            return false;
        };
        if self.http.check_url(&parsed).is_err() {
            return false;
        }
        let initialize = serde_json::json!({
            "jsonrpc": "2.0",
            "id": 0,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": mcp_toolset::MCP_CLIENT_NAME, "version": "1"},
            },
        });
        let request = self
            .http
            .transport()
            .post(parsed)
            .header("accept", "application/json, text/event-stream");
        let request = match header {
            Some(name) => request.header(name, api_key),
            None => request.bearer_auth(api_key),
        };
        match request
            .json(&initialize)
            .timeout(std::time::Duration::from_secs(10))
            .send()
            .await
        {
            Ok(response) => matches!(response.status().as_u16(), 401 | 403),
            Err(_) => false,
        }
    }

    /// The user's rows with their normalized address, leaving out rows whose
    /// URL does not parse and GitHub's, which the account link owns.
    async fn rows(
        &self,
        user: &MacroUserIdStr<'static>,
    ) -> Result<Vec<(ServerUrl, McpServerRecord)>, Report> {
        let rows = self
            .store
            .list(user)
            .await
            .map_err(|error| anyhow::Error::from(error).into_rootcause())?;

        Ok(rows
            .into_iter()
            .filter_map(|record| match ServerUrl::parse(&record.url) {
                Ok(url) => Some((url, record)),
                Err(error) => {
                    tracing::warn!(error = ?error, server = %record.server_name, "skipping an MCP server whose URL does not parse");
                    None
                }
            })
            .filter(|(url, _)| !is_github(url))
            .collect())
    }

    /// The user's row for `key`, which must be a server added by URL.
    async fn row(
        &self,
        user: &MacroUserIdStr<'static>,
        key: &ConnectorKey,
    ) -> Result<McpServerRecord, Report> {
        let ConnectorKey::Server(url) = key else {
            return Err(SourceRefusal::Unsupported(key.clone()).into());
        };

        self.rows(user)
            .await?
            .into_iter()
            .find(|(held, _)| held == url)
            .map(|(_, record)| record)
            .ok_or_else(|| SourceRefusal::NotFound(key.clone()).into())
    }

    async fn save(&self, record: &McpServerRecord) -> Result<(), Report> {
        self.store
            .save(record)
            .await
            .map_err(|error| anyhow::Error::from(error).into_rootcause())
    }

    fn connection(&self, url: ServerUrl, record: McpServerRecord) -> SourceConnection {
        let key = ConnectorKey::Server(url);
        let grant = grant(record.credentials.as_ref(), now_epoch_secs());
        SourceConnection {
            source: SourceKind::Native,
            key: key.clone(),
            source_id: record.url.clone(),
            name: record.server_name.clone(),
            enabled: record.enabled,
            grant,
            mcp: Some(Arc::new(NativeMcp {
                key,
                record,
                http: self.http.clone(),
                store: self.store.clone(),
            })),
            api: None,
        }
    }
}

/// Object-safe (`#[async_trait]`): the service holds it as a trait object.
#[async_trait::async_trait]
impl<S, O> crate::domain::ports::ServerDirectory for NativeSource<S, O>
where
    S: McpServerStore,
    O: OAuthClient,
    anyhow::Error: From<S::Err>,
{
    async fn add_server(
        &self,
        user: &MacroUserIdStr<'static>,
        url: &ServerUrl,
        name: &str,
        added_by: AddedBy,
    ) -> Result<SourceConnection, Report> {
        NativeSource::add_server(self, user, url, name, added_by).await
    }

    async fn set_api_key(
        &self,
        user: &MacroUserIdStr<'static>,
        url: &ServerUrl,
        api_key: &str,
        header: Option<&str>,
    ) -> Result<(), Report> {
        NativeSource::set_api_key(self, user, url, api_key, header).await
    }
}

#[async_trait::async_trait]
impl<S, O> Source for NativeSource<S, O>
where
    S: McpServerStore,
    O: OAuthClient,
    anyhow::Error: From<S::Err>,
{
    fn kind(&self) -> SourceKind {
        SourceKind::Native
    }

    #[tracing::instrument(skip_all, err)]
    async fn connections(
        &self,
        user: &MacroUserIdStr<'static>,
    ) -> Result<Vec<SourceConnection>, Report> {
        Ok(self
            .rows(user)
            .await?
            .into_iter()
            .map(|(url, record)| self.connection(url, record))
            .collect())
    }

    /// Native serves servers, not catalog apps: an overlaid app is served
    /// through its server's URL, which the resolver maps. It never provides
    /// an API (rule 6).
    async fn supports(
        &self,
        _app: &ConnectorId,
    ) -> Result<Option<crate::domain::models::Surfaces>, Report> {
        Ok(None)
    }

    /// Native never provides an API, so no background sync reads its
    /// connections.
    async fn holders(&self, _app: &ConnectorId) -> Result<Vec<MacroUserIdStr<'static>>, Report> {
        Ok(Vec::new())
    }

    /// Sign in to a server by URL through its OAuth authorization server.
    /// The row need not exist yet: completing the flow stores it.
    #[tracing::instrument(skip(self, user), err)]
    async fn start_connect(
        &self,
        user: &MacroUserIdStr<'static>,
        key: &ConnectorKey,
    ) -> Result<ConnectStep, Report> {
        let ConnectorKey::Server(url) = key else {
            return Err(SourceRefusal::Unsupported(key.clone()).into());
        };
        if is_github(url) {
            return Err(SourceRefusal::Unsupported(key.clone()).into());
        }

        let held = match self.row(user, key).await {
            Ok(record) => Some(record),
            Err(error) if is_not_found(&error) => None,
            Err(error) => return Err(error),
        };
        let (server_url, server_name) = held.as_ref().map_or_else(
            || (url.to_string(), default_name(url)),
            |record| (record.url.clone(), record.server_name.clone()),
        );
        let started = self
            .oauth
            .start_authorization(user, &server_url, &server_name)
            .await;

        // A server that asks for a sign-in is not usable until one finishes,
        // so a held row never signed in to records the attempt: its grant
        // reads as dead (needs sign-in) until the callback stores a token,
        // and stays so if the user abandons it. A server with no
        // authorization at all takes anonymous requests and is left as is.
        // An earlier attempt that never got a token is cleared when the
        // server turns out to need no sign-in.
        let unfinished = |record: &McpServerRecord| {
            record
                .credentials
                .as_ref()
                .is_some_and(|credentials| credentials.token_response.is_none())
        };
        match (&started, held) {
            (Err(error), Some(record)) if offers_no_sign_in(error) && unfinished(&record) => {
                self.store
                    .clear_credentials(user, &record.url)
                    .await
                    .map_err(|error| anyhow::Error::from(error).into_rootcause())?;
            }
            (_, Some(record)) if record.credentials.is_none() => {
                let client_id = match &started {
                    Ok(page) => Some(client_id_of(page)),
                    Err(error) if offers_no_sign_in(error) => None,
                    Err(_) => Some(String::new()),
                };
                if let Some(client_id) = client_id {
                    self.save(&McpServerRecord {
                        credentials: Some(StoredCredentials::new(
                            client_id,
                            None,
                            Vec::new(),
                            None,
                        )),
                        ..record
                    })
                    .await?;
                }
            }
            _ => {}
        }

        let authorization_url = match started {
            Ok(page) => page,
            // Nothing to sign in to: the server is usable as it is.
            Err(error) if offers_no_sign_in(&error) => return Ok(ConnectStep::Connected),
            Err(error) => return Err(error.into_rootcause()),
        };
        Ok(ConnectStep::OpenUrl(Url::parse(&authorization_url)?))
    }

    /// Native connections complete through the OAuth callback (the server
    /// sign-ins in `domain::sign_in`), never by app.
    async fn complete_connect(
        &self,
        _user: &MacroUserIdStr<'static>,
        app: &ConnectorId,
    ) -> Result<SourceConnection, Report> {
        Err(SourceRefusal::Unsupported(ConnectorKey::App(app.clone())).into())
    }

    #[tracing::instrument(skip(self, user), err)]
    async fn set_enabled(
        &self,
        user: &MacroUserIdStr<'static>,
        key: &ConnectorKey,
        enabled: bool,
    ) -> Result<(), Report> {
        let mut record = self.row(user, key).await?;
        record.enabled = enabled;
        self.save(&record).await
    }

    #[tracing::instrument(skip(self, user, name), err)]
    async fn rename(
        &self,
        user: &MacroUserIdStr<'static>,
        key: &ConnectorKey,
        name: &str,
    ) -> Result<(), Report> {
        let name = name.trim();
        if name.is_empty() {
            return Err(SourceRefusal::EmptyName.into());
        }
        let mut record = self.row(user, key).await?;
        record.server_name = name.to_owned();
        self.save(&record).await
    }

    /// Delete the row and the grant it holds. Removing a server the user does
    /// not hold succeeds.
    #[tracing::instrument(skip(self, user), err)]
    async fn remove(
        &self,
        user: &MacroUserIdStr<'static>,
        key: &ConnectorKey,
    ) -> Result<(), Report> {
        let record = match self.row(user, key).await {
            Ok(record) => record,
            Err(error) if is_not_found(&error) => return Ok(()),
            Err(error) => return Err(error),
        };
        self.store
            .delete(user, &record.url)
            .await
            .map_err(|error| anyhow::Error::from(error).into_rootcause())
    }

    /// Closing is removing: the grant lives only in the deleted row, with no
    /// provider to revoke it at.
    async fn close(
        &self,
        user: &MacroUserIdStr<'static>,
        key: &ConnectorKey,
    ) -> Result<(), Report> {
        self.remove(user, key).await
    }
}

/// One stored server, dialed with its own grant.
struct NativeMcp<S> {
    key: ConnectorKey,
    record: McpServerRecord,
    http: McpHttp,
    store: Arc<S>,
}

#[async_trait::async_trait]
impl<S: McpServerStore> McpConnection for NativeMcp<S> {
    /// Today's in-process connect: rmcp refreshes the grant lazily and the
    /// rotated grant is written back to the row.
    async fn dial(&self) -> Result<McpServer, Report> {
        self.record
            .connect(&self.http, self.store.clone())
            .await
            .map_err(|error| {
                if matches!(
                    error.downcast_ref::<AuthError>(),
                    Some(AuthError::AuthorizationRequired)
                ) {
                    SourceRefusal::NeedsReauth(self.key.clone()).into()
                } else {
                    error.into_rootcause()
                }
            })
    }

    /// The stored bearer, refreshed and written back first if it is about to
    /// expire; no bearer for a server added without signing in.
    async fn upstream(&self) -> Result<Upstream, Report> {
        let url = Url::parse(&self.record.url)?;
        if let Some((name, token)) = self
            .record
            .credentials
            .as_ref()
            .and_then(api_key_header_value)
        {
            let mut headers = http::HeaderMap::new();
            let mut value = http::HeaderValue::from_str(&token)?;
            value.set_sensitive(true);
            headers.insert(name, value);
            return Ok(Upstream::new(url, None, headers));
        }
        let access = server_access(&self.record, &self.http, self.store.clone()).await?;
        let bearer = match access {
            ServerAccess::Anonymous => None,
            ServerAccess::Bearer(token) => Some(token),
            ServerAccess::AuthorizationRequired => {
                return Err(SourceRefusal::NeedsReauth(self.key.clone()).into());
            }
        };
        Ok(Upstream::new(url, bearer, http::HeaderMap::new()))
    }
}

/// What a row's stored credentials hold, from what the row itself shows:
/// no network call, so a refresh token the server has since revoked still
/// reads as working until a dial or the proxy finds out. Dead is what the
/// proxy would answer "authorization required" for without asking the
/// server: a sign-in that never finished, or an expired token with no
/// refresh token.
pub(crate) fn grant(credentials: Option<&StoredCredentials>, now_epoch_secs: u64) -> GrantState {
    let Some(credentials) = credentials else {
        return GrantState::Missing;
    };
    let Some(token) = &credentials.token_response else {
        return GrantState::Dead;
    };
    if unexpired_access_token(credentials, now_epoch_secs).is_none()
        && token.refresh_token().is_none()
    {
        return GrantState::Dead;
    }

    GrantState::Working
}

/// Whether `url` is GitHub's MCP server, whose rows belong to the account
/// link source.
pub(crate) fn is_github(url: &ServerUrl) -> bool {
    ServerUrl::parse(GITHUB_MCP_SERVER_URL).is_ok_and(|github| github == *url)
}

/// The name a server signed in to before it was added goes by: its host.
fn default_name(url: &ServerUrl) -> String {
    Url::parse(url.as_str())
        .ok()
        .and_then(|url| url.host_str().map(str::to_owned))
        .unwrap_or_else(|| url.to_string())
}

/// The client an authorization page was made for, from its `client_id`.
fn client_id_of(page: &str) -> String {
    Url::parse(page)
        .ok()
        .and_then(|url| {
            url.query_pairs()
                .find(|(name, _)| name == "client_id")
                .map(|(_, value)| value.into_owned())
        })
        .unwrap_or_default()
}

/// Whether starting a sign-in failed because the server has no
/// authorization to sign in to: one that takes anonymous requests.
fn offers_no_sign_in(error: &anyhow::Error) -> bool {
    error.chain().any(|cause| {
        matches!(
            cause.downcast_ref::<AuthError>(),
            Some(AuthError::NoAuthorizationSupport)
        )
    })
}

fn is_not_found(error: &Report) -> bool {
    matches!(
        error.downcast_current_context::<SourceRefusal>(),
        Some(SourceRefusal::NotFound(_))
    )
}
