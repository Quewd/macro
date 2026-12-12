//! Submitting a message over SMTP with the mailbox's app-specific password.

use lettre::{
    AsyncSmtpTransport, AsyncTransport, Tokio1Executor,
    address::{Address, Envelope},
    transport::smtp::{authentication::Credentials, client::Tls},
};

use crate::{CONNECT_TIMEOUT, IcloudLogin, SMTP_HOST, SMTP_PORT};

/// Where a message is submitted: iCloud with STARTTLS, or a plain local
/// server in tests.
#[derive(Clone, Debug)]
pub struct SmtpEndpoint {
    host: String,
    port: u16,
    tls: bool,
}

impl SmtpEndpoint {
    /// iCloud Mail.
    pub fn icloud() -> Self {
        Self {
            host: SMTP_HOST.to_owned(),
            port: SMTP_PORT,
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

/// Why a submission failed.
#[derive(Debug, thiserror::Error)]
pub enum SmtpError {
    /// The server refused the address and password.
    #[error("iCloud Mail refused the address or app-specific password")]
    Rejected,
    /// The server refused the message itself; sending it again won't help.
    #[error("iCloud Mail refused the message")]
    Refused,
    /// An address is not one SMTP can carry.
    #[error("a sender or recipient address is invalid")]
    InvalidAddress,
    /// The server could not be reached or the answer was lost: the message
    /// may or may not have been accepted.
    #[error("iCloud Mail is unavailable: {0}")]
    Unavailable(String),
}

/// Submits `mime` from the login's address to `recipients`. The MIME must not
/// carry a `Bcc` header: blind recipients belong only in `recipients`.
pub async fn submit(
    endpoint: &SmtpEndpoint,
    login: &IcloudLogin,
    recipients: &[String],
    mime: &[u8],
) -> Result<(), SmtpError> {
    let from: Address = login
        .address
        .parse()
        .map_err(|_| SmtpError::InvalidAddress)?;
    let to = recipients
        .iter()
        .map(|recipient| recipient.trim().parse::<Address>())
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| SmtpError::InvalidAddress)?;
    let envelope = Envelope::new(Some(from), to).map_err(|_| SmtpError::InvalidAddress)?;
    let credentials = Credentials::new(login.address.clone(), login.password.expose().to_owned());
    let builder = if endpoint.tls {
        AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&endpoint.host)
            .map_err(|error| SmtpError::Unavailable(error.to_string()))?
    } else {
        AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&endpoint.host).tls(Tls::None)
    };
    let transport = builder
        .port(endpoint.port)
        .credentials(credentials)
        .timeout(Some(CONNECT_TIMEOUT))
        .build();
    transport
        .send_raw(&envelope, mime)
        .await
        .map(|_| ())
        .map_err(|error| {
            if let Some(code) = error.status() {
                match u16::from(code) {
                    535 | 534 | 530 => SmtpError::Rejected,
                    500..=599 => SmtpError::Refused,
                    _ => SmtpError::Unavailable(error.to_string()),
                }
            } else {
                SmtpError::Unavailable(error.to_string())
            }
        })
}
