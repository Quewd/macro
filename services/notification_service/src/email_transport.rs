//! How notification emails leave: the SMTP relay when one is configured,
//! otherwise SES.

#[cfg(test)]
mod test;

use ::notification::outbound::email::{EmailServiceOps, OutgoingEmail};
use rootcause::Report;
use ses_client::{SmtpEmail, SmtpRelay};

/// The configured email service.
pub(crate) enum EmailTransport {
    Ses(aws_sdk_sesv2::Client),
    /// Delivery tracking is an SES feature, so it is not sent here.
    Smtp(SmtpRelay),
}

impl EmailTransport {
    pub(crate) fn new(relay: Option<SmtpRelay>, ses: aws_sdk_sesv2::Client) -> Self {
        relay.map_or(Self::Ses(ses), Self::Smtp)
    }
}

impl EmailServiceOps for EmailTransport {
    async fn send_email(&self, email: &OutgoingEmail<'_>) -> Result<(), Report> {
        match self {
            Self::Ses(client) => EmailServiceOps::send_email(client, email).await,
            Self::Smtp(relay) => relay
                .send(&SmtpEmail {
                    from: &email.from,
                    to: email.to,
                    reply_to: email.reply_to,
                    subject: email.subject,
                    html: email.html_body,
                    text: email.text_body,
                })
                .await
                .map_err(|error| rootcause::report!("SMTP send failed: {error:#}")),
        }
    }
}
