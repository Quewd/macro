mod invite_user;
mod send_email;
mod send_email_smtp;
#[cfg(test)]
mod test;
#[cfg(any(test, feature = "testing"))]
pub mod testing;

use aws_sdk_sesv2 as ses;
#[allow(unused_imports)]
use mockall::automock;
pub use send_email_smtp::{SmtpEmail, SmtpRelay};

quewd_env_var::maybe_env_vars! {
    struct SmtpHost;
    struct SmtpPort;
    /// The one address all mail leaves from. Unset keeps each caller's own.
    struct MailFromAddress;
}

#[cfg(test)]
pub use MockSesClient as Ses;
#[cfg(not(test))]
pub use SesClient as Ses;

/// The address all mail must leave from (`MAIL_FROM_ADDRESS`), for a mail
/// provider that accepts a single verified sender.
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
    invite_email: Option<String>,
    environment: String,
}

#[cfg_attr(test, automock)]
impl SesClient {
    /// Construct from the environment: route to SMTP when `SMTP_HOST` is set,
    /// otherwise SES. The SES client is still passed in (and kept for the SES
    /// path) so callers don't branch.
    pub fn from_env(inner: ses::Client, environment: &str) -> Self {
        let transport = SmtpRelay::from_env().map_or(Transport::Ses(inner), Transport::Smtp);
        Self {
            transport,
            sender: configured_sender(),
            invite_email: None,
            environment: environment.to_string(),
        }
    }

    /// Sets the invite_email
    pub fn invite_email(mut self, invite_email: &str) -> Self {
        self.invite_email = Some(invite_email.to_string());
        self
    }

    /// Sends an invitation email to the user
    #[tracing::instrument(skip(self))]
    pub async fn invite_user(&self, organization_name: &str, email: &str) -> anyhow::Result<()> {
        let Some(invite_email) = self.invite_email.clone() else {
            return Err(anyhow::anyhow!("invite_email is not set"));
        };
        let html = invite_user::build_user_invite_message(
            organization_name,
            &invite_user::app_origin(&self.environment),
        );
        self.deliver(
            &invite_email,
            email,
            invite_user::INVITE_USER_SUBJECT,
            &html,
        )
        .await
    }

    /// Sends an email to the user
    #[tracing::instrument(skip(self, subject, content))]
    pub async fn send_email(
        &self,
        from_email: &str,
        to_email: &str,
        subject: &str,
        content: &str,
    ) -> anyhow::Result<()> {
        self.deliver(from_email, to_email, subject, content).await
    }
}

impl SesClient {
    /// Route a fully-rendered HTML email through the active transport.
    async fn deliver(
        &self,
        from_email: &str,
        to_email: &str,
        subject: &str,
        content: &str,
    ) -> anyhow::Result<()> {
        let from_email = self.sender.as_deref().unwrap_or(from_email);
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
