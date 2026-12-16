//! SMTP delivery, used instead of SES when `SMTP_HOST` is set: the local mail
//! catcher, or a relay on the deployment's private network.

use crate::{SmtpHost, SmtpPort};
use anyhow::{Context, Result};
use lettre::address::Envelope;
use lettre::message::header::{HeaderName, HeaderValue};
use lettre::message::{Mailbox, MultiPart, SinglePart};
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};

const DEFAULT_PORT: u16 = 1025;

/// An SMTP server reached in plaintext, without a login. It must be on this
/// machine or the deployment's private network.
#[derive(Clone, Debug)]
pub struct SmtpRelay {
    host: String,
    port: u16,
}

/// One email for [`SmtpRelay::send`].
#[derive(Clone, Copy, Debug)]
pub struct SmtpEmail<'a> {
    /// The From header: an address, with an optional display name.
    pub from: &'a str,
    /// The recipient's address.
    pub to: &'a str,
    /// The address replies go to, when it is not the From address.
    pub reply_to: Option<&'a str>,
    /// The subject line.
    pub subject: &'a str,
    /// The HTML body.
    pub html: &'a str,
    /// The plain-text alternative to the HTML body.
    pub text: Option<&'a str>,
}

impl SmtpRelay {
    /// A relay at `host` and `port`.
    pub fn new(host: String, port: u16) -> Self {
        Self { host, port }
    }

    /// The relay `SMTP_HOST` and `SMTP_PORT` name, or `None` without a host.
    pub fn from_env() -> Option<Self> {
        let host = SmtpHost::new()?.value()?.to_owned();
        if host.is_empty() {
            return None;
        }
        let port = SmtpPort::new()
            .and_then(|port| port.value()?.parse().ok())
            .unwrap_or(DEFAULT_PORT);
        Some(Self::new(host, port))
    }

    /// Sends `email`. An error means the relay did not accept it.
    pub async fn send(&self, email: &SmtpEmail<'_>) -> Result<()> {
        let from = mailbox(email.from).context("parsing from address")?;
        let to = mailbox(email.to).context("parsing to address")?;
        let envelope = Envelope::new(Some(from.email), vec![to.email.clone()])
            .context("building SMTP envelope")?;
        let mut message = Message::builder()
            .envelope(envelope)
            .raw_header(from_header(email.from)?)
            .to(to)
            .subject(email.subject);
        if let Some(reply_to) = email.reply_to {
            message = message.reply_to(mailbox(reply_to).context("parsing reply-to address")?);
        }
        let html = email.html.to_owned();
        let message = match email.text {
            Some(text) => {
                message.multipart(MultiPart::alternative_plain_html(text.to_owned(), html))
            }
            None => message.singlepart(SinglePart::html(html)),
        }
        .context("building SMTP message")?;

        AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&self.host)
            .port(self.port)
            .build()
            .send(message)
            .await
            .context("sending via SMTP")?;
        Ok(())
    }
}

/// `from` as written: its name may already be encoded, and lettre would encode
/// it a second time.
fn from_header(from: &str) -> Result<HeaderValue> {
    anyhow::ensure!(
        from.is_ascii() && !from.contains(['\r', '\n']),
        "the From header must be one encoded line"
    );
    Ok(HeaderValue::dangerous_new_pre_encoded(
        HeaderName::new_from_ascii_str("From"),
        from.to_owned(),
        from.to_owned(),
    ))
}

fn mailbox(address: &str) -> Result<Mailbox> {
    address.parse().context("invalid email address")
}
