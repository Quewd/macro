use super::*;
use crate::outbound::guarded_http::AddressPolicy;
use crate::outbound::native::memory_store::MemoryStore;
use crate::outbound::native::models::StoredCredentials;
use oauth2::basic::BasicTokenType;
use oauth2::{AccessToken, RefreshToken, StandardTokenResponse};
use quewd_user_id::cowlike::CowLike;
use rmcp::transport::auth::VendorExtraTokenFields;
use std::sync::Mutex;

const WIKI: &str = "https://wiki.example.com/mcp";
const AUTHORIZE: &str = "https://auth.example.com/authorize?state=abc";

/// Records each sign-in it is asked to start, and completes every callback
/// with a grant for [`WIKI`].
#[derive(Default)]
struct FakeOAuth {
    started: Mutex<Vec<(String, String)>>,
    answer: Answer,
}

/// What [`FakeOAuth`] answers a sign-in start with.
#[derive(Default, Clone, Copy)]
enum Answer {
    /// The authorization page, for client `client-1`.
    #[default]
    Page,
    /// The server has no authorization: it takes anonymous requests.
    NoSignIn,
    /// The authorization server refused (say, registration failed).
    Refused,
}

impl OAuthClient for FakeOAuth {
    async fn start_authorization(
        &self,
        _user_id: &QuewdUserIdStr<'static>,
        server_url: &str,
        server_name: &str,
    ) -> anyhow::Result<String> {
        self.started
            .lock()
            .unwrap()
            .push((server_url.to_owned(), server_name.to_owned()));
        match self.answer {
            Answer::Page => Ok(format!("{AUTHORIZE}&client_id=client-1")),
            Answer::NoSignIn => Err(anyhow::Error::from(AuthError::NoAuthorizationSupport)),
            Answer::Refused => Err(anyhow::anyhow!("registration refused")),
        }
    }

    async fn exchange_authorization_code(
        &self,
        _code: &str,
        _state: &str,
    ) -> anyhow::Result<McpServerRecord> {
        Ok(McpServerRecord {
            credentials: Some(granted("fresh")),
            ..row(WIKI, true)
        })
    }
}

fn user() -> QuewdUserIdStr<'static> {
    QuewdUserIdStr::parse_from_str("macro|owner@example.com")
        .unwrap()
        .into_owned()
}

fn row(url: &str, enabled: bool) -> McpServerRecord {
    McpServerRecord {
        user_id: user(),
        url: url.to_owned(),
        server_name: "Wiki".to_owned(),
        credentials: None,
        enabled,
    }
}

/// A finished grant with a token of unknown expiry, which is handed out
/// without a refresh.
fn granted(token: &str) -> StoredCredentials {
    StoredCredentials::new(
        "client".to_owned(),
        Some(StandardTokenResponse::new(
            AccessToken::new(token.to_owned()),
            BasicTokenType::Bearer,
            VendorExtraTokenFields::default(),
        )),
        Vec::new(),
        None,
    )
}

/// A grant whose access token expired an hour ago, with `refresh` to
/// refresh it, if any.
fn expired(refresh: Option<&str>) -> StoredCredentials {
    let mut token = StandardTokenResponse::new(
        AccessToken::new("old".to_owned()),
        BasicTokenType::Bearer,
        VendorExtraTokenFields::default(),
    );
    token.set_expires_in(Some(&std::time::Duration::from_secs(60)));
    token.set_refresh_token(refresh.map(|refresh| RefreshToken::new(refresh.to_owned())));
    let received_at = crate::outbound::native::server_access::now_epoch_secs() - 3600;
    StoredCredentials::new(
        "client".to_owned(),
        Some(token),
        Vec::new(),
        Some(received_at),
    )
}

/// A client registered for a sign-in that never finished.
fn unfinished() -> StoredCredentials {
    StoredCredentials::new("client".to_owned(), None, Vec::new(), None)
}

fn server(url: &str) -> ConnectorKey {
    ConnectorKey::Server(ServerUrl::parse(url).unwrap())
}

struct Fixture {
    store: Arc<MemoryStore>,
    oauth: Arc<FakeOAuth>,
    source: NativeSource<MemoryStore, FakeOAuth>,
}

fn holding(rows: Vec<McpServerRecord>) -> Fixture {
    answering(rows, Answer::Page)
}

fn answering(rows: Vec<McpServerRecord>, answer: Answer) -> Fixture {
    let store = Arc::new(MemoryStore::holding(rows));
    let oauth = Arc::new(FakeOAuth {
        answer,
        ..FakeOAuth::default()
    });
    let source = NativeSource::new(
        store.clone(),
        oauth.clone(),
        McpHttp::new(AddressPolicy::AnyAddress).unwrap(),
    );
    Fixture {
        store,
        oauth,
        source,
    }
}

fn refusal(error: &Report) -> Option<&SourceRefusal> {
    error.downcast_current_context::<SourceRefusal>()
}

/// Every row is reported as its server's address, normalized; the resolver
/// decides which addresses are apps.
#[tokio::test]
async fn every_row_is_its_servers_address() {
    let fixture = holding(vec![
        McpServerRecord {
            credentials: Some(granted("token")),
            ..row("https://mcp.linear.app/mcp/", true)
        },
        row(WIKI, false),
    ]);

    let connections = fixture.source.connections(&user()).await.unwrap();

    let keys: Vec<_> = connections.iter().map(|c| c.key.clone()).collect();
    assert_eq!(keys, [server("https://mcp.linear.app/mcp"), server(WIKI)]);
    assert!(connections.iter().all(|c| c.source == SourceKind::Native));
    assert_eq!(connections[0].source_id, "https://mcp.linear.app/mcp/");
    assert!(connections[0].enabled);
    assert!(!connections[1].enabled);
}

/// A row's grant, from what the row shows: a finished grant works, a
/// sign-in that never finished or an expired token with nothing to refresh
/// it is dead, and a row never signed in to holds none.
#[tokio::test]
async fn a_rows_grant_is_read_from_the_row() {
    let fixture = holding(vec![
        McpServerRecord {
            credentials: Some(granted("token")),
            ..row("https://a.example.com/mcp", true)
        },
        McpServerRecord {
            credentials: Some(unfinished()),
            ..row("https://b.example.com/mcp", true)
        },
        row("https://c.example.com/mcp", true),
        McpServerRecord {
            credentials: Some(expired(None)),
            ..row("https://d.example.com/mcp", true)
        },
        McpServerRecord {
            credentials: Some(expired(Some("refresh"))),
            ..row("https://e.example.com/mcp", true)
        },
    ]);

    let grants: Vec<_> = fixture
        .source
        .connections(&user())
        .await
        .unwrap()
        .iter()
        .map(|c| c.grant)
        .collect();
    assert_eq!(
        grants,
        [
            GrantState::Working,
            GrantState::Dead,
            GrantState::Missing,
            GrantState::Dead,
            GrantState::Working
        ]
    );
}

/// Native provides MCP, never an API (rule 6), and serves no catalog app by
/// slug.
#[tokio::test]
async fn native_provides_mcp_and_never_an_api() {
    let fixture = holding(vec![row(WIKI, true)]);

    let connections = fixture.source.connections(&user()).await.unwrap();
    assert!(connections[0].mcp.is_some());
    assert!(connections[0].api.is_none());

    let linear = ConnectorId::parse("linear").unwrap();
    assert_eq!(fixture.source.supports(&linear).await.unwrap(), None);
    assert!(fixture.source.holders(&linear).await.unwrap().is_empty());
}

/// GitHub's row belongs to the account link source, in any spelling.
#[tokio::test]
async fn githubs_address_is_left_to_the_link() {
    let fixture = holding(vec![
        McpServerRecord {
            credentials: Some(granted("token")),
            ..row(&format!("{GITHUB_MCP_SERVER_URL}/"), true)
        },
        row(WIKI, true),
    ]);

    let keys: Vec<_> = fixture
        .source
        .connections(&user())
        .await
        .unwrap()
        .into_iter()
        .map(|c| c.key)
        .collect();
    assert_eq!(keys, [server(WIKI)]);

    let error = fixture
        .source
        .start_connect(&user(), &server(GITHUB_MCP_SERVER_URL))
        .await
        .unwrap_err();
    assert!(matches!(
        refusal(&error),
        Some(SourceRefusal::Unsupported(_))
    ));
}

#[tokio::test]
async fn another_users_rows_are_not_listed() {
    let other = QuewdUserIdStr::parse_from_str("macro|other@example.com")
        .unwrap()
        .into_owned();
    let fixture = holding(vec![McpServerRecord {
        user_id: other,
        ..row(WIKI, true)
    }]);

    assert!(
        fixture
            .source
            .connections(&user())
            .await
            .unwrap()
            .is_empty()
    );
}

#[tokio::test]
async fn a_user_adds_a_server_enabled_and_not_signed_in() {
    let fixture = holding(Vec::new());
    let url = ServerUrl::parse("http://localhost:9000/mcp").unwrap();

    let added = fixture
        .source
        .add_server(&user(), &url, " Local ", AddedBy::User)
        .await
        .unwrap();

    assert_eq!(added.key, ConnectorKey::Server(url));
    assert_eq!(added.name, "Local");
    assert!(added.enabled);
    assert_eq!(added.grant, GrantState::Missing);
    assert_eq!(fixture.store.rows().len(), 1);
}

/// Adding a URL the user already has, in another spelling, returns the
/// stored row with its grant untouched.
#[tokio::test]
async fn adding_a_held_url_keeps_its_grant() {
    let fixture = holding(vec![McpServerRecord {
        credentials: Some(granted("token")),
        ..row(&format!("{WIKI}/"), false)
    }]);

    let added = fixture
        .source
        .add_server(
            &user(),
            &ServerUrl::parse(WIKI).unwrap(),
            "Other",
            AddedBy::User,
        )
        .await
        .unwrap();

    assert_eq!(added.grant, GrantState::Working);
    assert!(!added.enabled);
    assert_eq!(added.name, "Wiki");
    let rows = fixture.store.rows();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].url, format!("{WIKI}/"));
}

/// Quewd connects to what an agent adds, so an agent may only add public
/// `https` servers.
#[tokio::test]
async fn an_agent_may_only_add_public_https() {
    let fixture = holding(Vec::new());

    for url in [
        "http://wiki.example.com/mcp",
        "https://localhost/mcp",
        "https://10.0.0.5/mcp",
        "https://db.internal/mcp",
    ] {
        let url = ServerUrl::parse(url).unwrap();
        let error = fixture
            .source
            .add_server(&user(), &url, "Wiki", AddedBy::Agent)
            .await
            .unwrap_err();
        assert_eq!(refusal(&error), Some(&SourceRefusal::NonPublic(url)));
    }
    assert!(fixture.store.rows().is_empty());

    fixture
        .source
        .add_server(
            &user(),
            &ServerUrl::parse(WIKI).unwrap(),
            "Wiki",
            AddedBy::Agent,
        )
        .await
        .unwrap();
    assert_eq!(fixture.store.rows().len(), 1);
}

#[tokio::test]
async fn an_empty_name_is_refused() {
    let fixture = holding(vec![row(WIKI, true)]);

    let error = fixture
        .source
        .add_server(
            &user(),
            &ServerUrl::parse("https://new.example.com/mcp").unwrap(),
            "  ",
            AddedBy::User,
        )
        .await
        .unwrap_err();
    assert_eq!(refusal(&error), Some(&SourceRefusal::EmptyName));

    let error = fixture
        .source
        .rename(&user(), &server(WIKI), " ")
        .await
        .unwrap_err();
    assert_eq!(refusal(&error), Some(&SourceRefusal::EmptyName));
}

/// Changes find the row by its normalized address and save it in the
/// spelling it was stored under, keeping its grant.
#[tokio::test]
async fn toggling_and_renaming_change_the_stored_row() {
    let stored = format!("{WIKI}/");
    let fixture = holding(vec![McpServerRecord {
        credentials: Some(granted("token")),
        ..row(&stored, true)
    }]);

    fixture
        .source
        .set_enabled(&user(), &server(WIKI), false)
        .await
        .unwrap();
    fixture
        .source
        .rename(&user(), &server(WIKI), "Team wiki")
        .await
        .unwrap();

    let rows = fixture.store.rows();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].url, stored);
    assert!(!rows[0].enabled);
    assert_eq!(rows[0].server_name, "Team wiki");
    assert!(rows[0].credentials.is_some());
}

#[tokio::test]
async fn changing_a_server_the_user_lacks_is_not_found() {
    let fixture = holding(Vec::new());

    let error = fixture
        .source
        .set_enabled(&user(), &server(WIKI), false)
        .await
        .unwrap_err();
    assert_eq!(
        refusal(&error),
        Some(&SourceRefusal::NotFound(server(WIKI)))
    );
}

/// Native holds servers only; the service passes an overlaid app's server
/// address, never the app.
#[tokio::test]
async fn an_app_key_is_unsupported() {
    let fixture = holding(vec![row(WIKI, true)]);
    let app = ConnectorKey::App(ConnectorId::parse("linear").unwrap());

    for error in [
        fixture
            .source
            .set_enabled(&user(), &app, false)
            .await
            .unwrap_err(),
        fixture
            .source
            .rename(&user(), &app, "Linear")
            .await
            .unwrap_err(),
        fixture.source.remove(&user(), &app).await.unwrap_err(),
        fixture
            .source
            .start_connect(&user(), &app)
            .await
            .unwrap_err(),
    ] {
        assert_eq!(
            refusal(&error),
            Some(&SourceRefusal::Unsupported(app.clone()))
        );
    }
}

#[tokio::test]
async fn removing_deletes_the_row_in_its_stored_spelling() {
    let fixture = holding(vec![row(&format!("{WIKI}/"), true)]);

    fixture.source.remove(&user(), &server(WIKI)).await.unwrap();
    assert!(fixture.store.rows().is_empty());

    // Removing again succeeds.
    fixture.source.remove(&user(), &server(WIKI)).await.unwrap();
}

/// Signing in starts the OAuth flow for the stored row, or for an address
/// not added yet under its host's name.
#[tokio::test]
async fn connecting_a_server_starts_its_oauth_sign_in() {
    let fixture = holding(vec![row(&format!("{WIKI}/"), true)]);

    let step = fixture
        .source
        .start_connect(&user(), &server(WIKI))
        .await
        .unwrap();
    assert_eq!(
        step,
        ConnectStep::OpenUrl(Url::parse(&format!("{AUTHORIZE}&client_id=client-1")).unwrap())
    );

    fixture
        .source
        .start_connect(&user(), &server("https://new.example.com/mcp"))
        .await
        .unwrap();

    assert_eq!(
        *fixture.oauth.started.lock().unwrap(),
        [
            (format!("{WIKI}/"), "Wiki".to_owned()),
            (
                "https://new.example.com/mcp".to_owned(),
                "new.example.com".to_owned()
            ),
        ]
    );
}

async fn status_after_connecting(answer: Answer, held: McpServerRecord) -> GrantState {
    let fixture = answering(vec![held], answer);
    let _ = fixture.source.start_connect(&user(), &server(WIKI)).await;
    let connections = fixture.source.connections(&user()).await.unwrap();
    connections[0].grant
}

/// A server that asks for a sign-in needs one until it finishes: starting
/// it, abandoning it, or failing to start it never reads as connected.
#[tokio::test]
async fn a_sign_in_started_and_not_finished_needs_one() {
    assert_eq!(
        status_after_connecting(Answer::Page, row(WIKI, true)).await,
        GrantState::Dead
    );
    assert_eq!(
        status_after_connecting(Answer::Refused, row(WIKI, true)).await,
        GrantState::Dead
    );
}

/// A server with no authorization takes anonymous requests: it stays usable.
#[tokio::test]
async fn a_server_with_no_sign_in_stays_usable() {
    assert_eq!(
        status_after_connecting(Answer::NoSignIn, row(WIKI, true)).await,
        GrantState::Missing
    );
}

/// Connecting a server with nothing to sign in to succeeds: it is usable
/// as it is, so there is no page to open (not an error).
#[tokio::test]
async fn connecting_a_server_with_no_sign_in_is_done_at_once() {
    let fixture = answering(vec![row(WIKI, true)], Answer::NoSignIn);
    let step = fixture
        .source
        .start_connect(&user(), &server(WIKI))
        .await
        .expect("nothing to sign in to is not an error");
    assert_eq!(step, ConnectStep::Connected);
}

/// A server first taken for one that signs in (an attempt that never got a
/// token) is usable again once it turns out to take anonymous requests.
#[tokio::test]
async fn an_unfinished_attempt_clears_when_the_server_needs_no_sign_in() {
    let held = McpServerRecord {
        credentials: Some(StoredCredentials::new(
            String::new(),
            None,
            Vec::new(),
            None,
        )),
        ..row(WIKI, true)
    };
    assert_eq!(
        status_after_connecting(Answer::NoSignIn, held).await,
        GrantState::Missing
    );
}

/// Signing in again to a server already granted keeps its grant until the
/// new one arrives.
#[tokio::test]
async fn signing_in_again_keeps_a_working_grant() {
    let held = McpServerRecord {
        credentials: Some(granted("kept")),
        ..row(WIKI, true)
    };
    assert_eq!(
        status_after_connecting(Answer::Page, held).await,
        GrantState::Working
    );
}

#[tokio::test]
async fn an_app_does_not_complete_through_native() {
    let fixture = holding(Vec::new());

    let error = fixture
        .source
        .complete_connect(&user(), &ConnectorId::parse("linear").unwrap())
        .await
        .unwrap_err();
    assert!(matches!(
        refusal(&error),
        Some(SourceRefusal::Unsupported(_))
    ));
}

async fn upstream(record: McpServerRecord) -> Result<Upstream, Report> {
    let fixture = holding(vec![record]);
    let connection = fixture.source.connections(&user()).await.unwrap().remove(0);
    connection.mcp.unwrap().upstream().await
}

/// A live token goes to the proxy as the bearer, without touching the
/// network.
#[tokio::test]
async fn the_proxy_gets_the_live_bearer() {
    let upstream = upstream(McpServerRecord {
        credentials: Some(granted("live")),
        ..row(WIKI, true)
    })
    .await
    .unwrap();

    assert_eq!(upstream.url().as_str(), WIKI);
    assert_eq!(upstream.bearer(), Some("live"));
}

/// A server added without signing in is called anonymously.
#[tokio::test]
async fn a_server_without_a_grant_is_called_anonymously() {
    let upstream = upstream(row(WIKI, true)).await.unwrap();

    assert_eq!(upstream.bearer(), None);
}

#[tokio::test]
async fn a_sign_in_that_never_finished_needs_reauth() {
    let error = upstream(McpServerRecord {
        credentials: Some(unfinished()),
        ..row(WIKI, true)
    })
    .await
    .unwrap_err();

    assert_eq!(
        refusal(&error),
        Some(&SourceRefusal::NeedsReauth(server(WIKI)))
    );
}

/// Answers every request with `status` and records the headers it saw.
async fn serve_status(status: u16) -> (String, Arc<Mutex<Vec<String>>>) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/mcp", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = seen.clone();
    tokio::spawn(async move {
        loop {
            let Ok((mut stream, _)) = listener.accept().await else {
                return;
            };
            let mut buffer = vec![0u8; 8192];
            let read = stream.read(&mut buffer).await.unwrap_or(0);
            log.lock()
                .unwrap()
                .push(String::from_utf8_lossy(&buffer[..read]).to_lowercase());
            let reply =
                format!("HTTP/1.1 {status} X\r\ncontent-length: 0\r\nconnection: close\r\n\r\n");
            let _ = stream.write_all(reply.as_bytes()).await;
        }
    });
    (url, seen)
}

/// A key is stored as the server's grant, which reads as working, and the
/// proxy sends it as the bearer.
#[tokio::test]
async fn an_api_key_is_stored_as_a_working_bearer() {
    let (url, seen) = serve_status(200).await;
    let fixture = holding(vec![row(&url, true)]);
    let server_url = ServerUrl::parse(&url).unwrap();

    fixture
        .source
        .set_api_key(&user(), &server_url, "sk-live", None)
        .await
        .unwrap();

    let connection = fixture.source.connections(&user()).await.unwrap().remove(0);
    assert_eq!(connection.grant, GrantState::Working);
    let upstream = connection.mcp.unwrap().upstream().await.unwrap();
    assert_eq!(upstream.bearer(), Some("sk-live"));
    let probe = seen.lock().unwrap().join("");
    assert!(probe.contains("authorization: bearer sk-live"), "{probe}");
}

/// A key under a header of its own is sent as that header, with no bearer.
#[tokio::test]
async fn an_api_key_can_ride_in_a_named_header() {
    let (url, seen) = serve_status(200).await;
    let fixture = holding(vec![row(&url, true)]);
    let server_url = ServerUrl::parse(&url).unwrap();

    fixture
        .source
        .set_api_key(&user(), &server_url, "sk-live", Some("X-Api-Key"))
        .await
        .unwrap();

    let connection = fixture.source.connections(&user()).await.unwrap().remove(0);
    assert_eq!(connection.grant, GrantState::Working);
    let upstream = connection.mcp.unwrap().upstream().await.unwrap();
    assert_eq!(upstream.bearer(), None);
    assert_eq!(
        upstream.headers().get("x-api-key").unwrap().as_bytes(),
        b"sk-live"
    );
    let probe = seen.lock().unwrap().join("");
    assert!(probe.contains("x-api-key: sk-live"), "{probe}");
    assert!(!probe.contains("authorization:"), "{probe}");
}

/// A server that answers 401 or 403 to the key is not kept as signed in.
#[tokio::test]
async fn a_key_the_server_refuses_is_not_stored() {
    for status in [401, 403] {
        let (url, _) = serve_status(status).await;
        let fixture = holding(vec![row(&url, true)]);
        let server_url = ServerUrl::parse(&url).unwrap();

        let error = fixture
            .source
            .set_api_key(&user(), &server_url, "wrong", None)
            .await
            .unwrap_err();

        assert_eq!(
            refusal(&error),
            Some(&SourceRefusal::ApiKeyRejected(server_url)),
            "{status}"
        );
        assert!(fixture.store.rows()[0].credentials.is_none());
    }
}
