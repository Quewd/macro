mod invite_user;
mod send_email;
mod send_email_smtp;
#[cfg(test)]
mod test;
#[cfg(any(test, feature = "testing"))]
pub mod testing;

use anyhow::Context as _;
use aws_sdk_sesv2 as ses;
#[allow(unused_imports)]
use mockall::automock;
pub use send_email_smtp::{SmtpEmail, SmtpRelay};

quewd_env_var::maybe_env_vars! {
    struct SmtpHost;
    struct SmtpPort;
    /// The one address all mail leaves from. Nothing is sent without it.
    struct MailFromAddress;
}

#[cfg(test)]
pub use MockSesClient as Ses;
#[cfg(not(test))]
pub use SesClient as Ses;

/// The one address all mail leaves from (`MAIL_FROM_ADDRESS`).
/// `models_email::sign_in_email` reads it too, to hide sign-in mail.
pub fn configured_sender() -> Option<String> {
    let sender = MailFromAddress::new()?.value()?.to_owned();
    (!sender.is_empty()).then_some(sender)
}

/// How outbound mail is delivered: SMTP when `SMTP_HOST` is set, else SES.
#[derive(Clone, Debug)]
enum Transport {
    Ses(ses::Client),
    Smtp(SmtpRelay),
}

#[derive(Clone, Debug)]
pub struct SesClient {
    transport: Transport,
    sender: Option<String>,
}

#[cfg_attr(test, automock)]
impl SesClient {
    /// Construct from the environment: route to SMTP when `SMTP_HOST` is set,
    /// otherwise SES. The SES client is still passed in (and kept for the SES
    /// path) so callers don't branch.
    pub fn from_env(inner: ses::Client) -> Self {
        let transport = SmtpRelay::from_env().map_or(Transport::Ses(inner), Transport::Smtp);
        Self {
            transport,
            sender: configured_sender(),
        }
    }

    /// Sends an invitation email to the user
    #[tracing::instrument(skip(self))]
    pub async fn invite_user(&self, organization_name: &str, email: &str) -> anyhow::Result<()> {
        let html =
            invite_user::build_user_invite_message(organization_name, &invite_user::app_origin()?);
        self.deliver(email, invite_user::INVITE_USER_SUBJECT, &html)
            .await
    }

    /// Sends an email to the user
    #[tracing::instrument(skip(self, subject, content))]
    pub async fn send_email(
        &self,
        to_email: &str,
        subject: &str,
        content: &str,
    ) -> anyhow::Result<()> {
        self.deliver(to_email, subject, content).await
    }
}

impl SesClient {
    /// A client that sends through `relay` from `sender`, for tests and tools
    /// that name their relay instead of reading the environment.
    pub fn smtp(relay: SmtpRelay, sender: impl Into<String>) -> Self {
        Self {
            transport: Transport::Smtp(relay),
            sender: Some(sender.into()),
        }
    }

    /// The app origin links in mail point to (`OVERRIDE_APP_SERVICE_URL`).
    pub fn app_origin() -> anyhow::Result<String> {
        invite_user::app_origin()
    }

    /// Route a fully-rendered HTML email through the active transport.
    async fn deliver(&self, to_email: &str, subject: &str, content: &str) -> anyhow::Result<()> {
        let from_email = self
            .sender
            .as_deref()
            .context("MAIL_FROM_ADDRESS is not set")?;
        match &self.transport {
            Transport::Ses(client) => {
                send_email::send_email(client, from_email, to_email, subject, content).await
            }
            Transport::Smtp(relay) => {
                relay
                    .send(&SmtpEmail {
                        from: from_email,
                        to: to_email,
                        reply_to: None,
                        subject,
                        html: content,
                        text: None,
                    })
                    .await
            }
        }
    }
}
