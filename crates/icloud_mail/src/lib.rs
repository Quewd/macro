//! iCloud Mail over IMAP and SMTP with an app-specific password: the hosts,
//! the credential type, and an authenticated IMAP session.
#![deny(missing_docs)]

use std::{fmt, sync::Arc, time::Duration};

use tokio::{
    io::{AsyncRead, AsyncWrite},
    net::TcpStream,
};
use zeroize::Zeroizing;

pub mod mailbox;
pub mod smtp;
#[cfg(test)]
mod test;

/// iCloud Mail's IMAP host, implicit TLS.
pub const IMAP_HOST: &str = "imap.mail.me.com";
/// iCloud Mail's IMAP port.
pub const IMAP_PORT: u16 = 993;
/// iCloud Mail's SMTP host, STARTTLS.
pub const SMTP_HOST: &str = "smtp.mail.me.com";
/// iCloud Mail's SMTP submission port.
pub const SMTP_PORT: u16 = 587;

/// How long connecting and logging in may take before the attempt counts as
/// unavailable rather than refused.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);

/// An app-specific password. Never printed; cleared when dropped.
pub struct AppPassword(Zeroizing<String>);

impl AppPassword {
    /// Accepts the password as Apple shows it (`xxxx-xxxx-xxxx-xxxx`) or
    /// without its dashes; surrounding spaces are dropped.
    pub fn new(value: &str) -> Result<Self, InvalidLogin> {
        let trimmed = value.trim();
        if trimmed.is_empty() || trimmed.chars().any(char::is_control) {
            return Err(InvalidLogin);
        }
        Ok(Self(Zeroizing::new(trimmed.to_owned())))
    }

    /// The password for an IMAP or SMTP login.
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for AppPassword {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("AppPassword([REDACTED])")
    }
}

/// An address and its app-specific password.
#[derive(Debug)]
pub struct IcloudLogin {
    /// The iCloud Mail address, lowercased.
    pub address: String,
    /// Its app-specific password.
    pub password: AppPassword,
}

/// The address or password is not one an iCloud login could accept.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
#[error("invalid iCloud Mail address or app-specific password")]
pub struct InvalidLogin;

impl IcloudLogin {
    /// Validates the shape of an address and app-specific password.
    pub fn new(address: &str, password: &str) -> Result<Self, InvalidLogin> {
        let address = address.trim().to_lowercase();
        if address.is_empty()
            || address.chars().any(|c| c.is_control() || c.is_whitespace())
            || !address.contains('@')
        {
            return Err(InvalidLogin);
        }
        Ok(Self {
            address,
            password: AppPassword::new(password)?,
        })
    }

    /// The login as one opaque secret, the shape a provider credential takes
    /// between the services. The address holds no line break, so the first one
    /// separates the two.
    pub fn to_secret(&self) -> Zeroizing<String> {
        Zeroizing::new(format!("{}\n{}", self.address, self.password.expose()))
    }

    /// Reads back [`IcloudLogin::to_secret`].
    pub fn from_secret(secret: &str) -> Result<Self, InvalidLogin> {
        let (address, password) = secret.split_once('\n').ok_or(InvalidLogin)?;
        Self::new(address, password)
    }
}

/// Where an IMAP session connects: iCloud over TLS, or a plain local server
/// in tests.
#[derive(Clone, Debug)]
pub struct ImapEndpoint {
    host: String,
    port: u16,
    tls: bool,
}

impl ImapEndpoint {
    /// iCloud Mail.
    pub fn icloud() -> Self {
        Self {
            host: IMAP_HOST.to_owned(),
            port: IMAP_PORT,
            tls: true,
        }
    }

    /// A plain-text server, for a local test double only.
    pub fn plain(host: impl Into<String>, port: u16) -> Self {
        Self {
            host: host.into(),
            port,
            tls: false,
        }
    }
}

/// The byte stream under a session: TLS to iCloud, plain to a test double.
pub trait ImapStream: AsyncRead + AsyncWrite + Unpin + Send + fmt::Debug {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send + fmt::Debug> ImapStream for T {}

/// An authenticated IMAP session.
pub type ImapSession = async_imap::Session<Box<dyn ImapStream>>;

/// Why a session could not be opened.
#[derive(Debug, thiserror::Error)]
pub enum ImapError {
    /// The server refused the address and password.
    #[error("iCloud Mail refused the address or app-specific password")]
    Rejected,
    /// The server could not be reached or answered unexpectedly; retrying may work.
    #[error("iCloud Mail is unavailable: {0}")]
    Unavailable(String),
}

/// Connects and logs in.
pub async fn open(endpoint: &ImapEndpoint, login: &IcloudLogin) -> Result<ImapSession, ImapError> {
    tokio::time::timeout(CONNECT_TIMEOUT, open_unbounded(endpoint, login))
        .await
        .map_err(|_| ImapError::Unavailable("timed out".into()))?
}

/// Checks that the address and password log in, then logs out.
pub async fn verify(endpoint: &ImapEndpoint, login: &IcloudLogin) -> Result<(), ImapError> {
    let mut session = open(endpoint, login).await?;
    // The answer is already known; a failed logout changes nothing.
    let _ = session.logout().await;
    Ok(())
}

async fn open_unbounded(
    endpoint: &ImapEndpoint,
    login: &IcloudLogin,
) -> Result<ImapSession, ImapError> {
    let tcp = TcpStream::connect((endpoint.host.as_str(), endpoint.port))
        .await
        .map_err(|error| ImapError::Unavailable(error.kind().to_string()))?;
    let stream: Box<dyn ImapStream> = if endpoint.tls {
        Box::new(tls(&endpoint.host, tcp).await?)
    } else {
        Box::new(tcp)
    };
    let mut client = async_imap::Client::new(stream);
    // The server speaks first; a missing greeting is not a refusal.
    client
        .read_response()
        .await
        .map_err(|error| ImapError::Unavailable(error.to_string()))?
        .ok_or_else(|| ImapError::Unavailable("no greeting".into()))?;
    client
        .login(&login.address, login.password.expose())
        .await
        .map_err(|(error, _)| match error {
            async_imap::error::Error::No(text) => login_refusal(&text),
            other => ImapError::Unavailable(other.to_string()),
        })
}

/// What a `NO` to `LOGIN` means. Only a refused credential asks the person
/// to reconnect; a busy or throttled server (RFC 5530 codes such as
/// `[UNAVAILABLE]`, `[LIMIT]`, `[INUSE]`) is retried.
pub fn login_refusal(text: &str) -> ImapError {
    // Only a refused credential asks the owner to reconnect: the
    // [AUTHENTICATIONFAILED] code, or a NO with no response code at all.
    // Every other code (throttling, connection limits, outages) is retried.
    let text = text.trim_start();
    let code = text
        .strip_prefix('[')
        .and_then(|rest| rest.split(']').next())
        .map(|code| code.split_whitespace().next().unwrap_or("").to_ascii_uppercase());
    match code.as_deref() {
        None | Some("AUTHENTICATIONFAILED") => ImapError::Rejected,
        Some(_) => ImapError::Unavailable("iCloud Mail refused the login for now".into()),
    }
}

/// Select the provider explicitly: workspace feature unification enables both
/// Rustls providers, so its process-wide automatic selection would panic.
async fn tls(
    host: &str,
    tcp: TcpStream,
) -> Result<tokio_rustls::client::TlsStream<TcpStream>, ImapError> {
    let config = rustls::ClientConfig::builder_with_provider(
        rustls::crypto::aws_lc_rs::default_provider().into(),
    )
    .with_safe_default_protocol_versions()
    .map_err(|error| ImapError::Unavailable(error.to_string()))?
    .with_root_certificates(rustls::RootCertStore::from_iter(
        webpki_roots::TLS_SERVER_ROOTS.iter().cloned(),
    ))
    .with_no_client_auth();
    let name = rustls::pki_types::ServerName::try_from(host.to_owned())
        .map_err(|error| ImapError::Unavailable(error.to_string()))?;
    tokio_rustls::TlsConnector::from(Arc::new(config))
        .connect(name, tcp)
        .await
        .map_err(|error| ImapError::Unavailable(error.kind().to_string()))
}
