//! Sending from an iCloud inbox: SMTP submission, then a read copy filed in
//! the mailbox's Sent folder so the message has the provider id that sync
//! will later read back.

use email::domain::mailbox::MailboxKey;
use email_api_client::domain::models::{EmailApiError, SendRequest, SentIds};
use icloud_mail::{
    ImapError,
    mailbox::{self, FolderUse},
    smtp::{self, SmtpEndpoint, SmtpError},
};
use sqlx::PgPool;
use tracing::Instrument;
use uuid::Uuid;

use super::icloud_mailbox::{IcloudLogins, IcloudMailboxGateway, MessageRef};

#[cfg(test)]
mod test;

/// iCloud's Sent folder when the server names none by its special use.
const SENT_FALLBACK: &str = "Sent Messages";

/// A message ready for SMTP. Holds the login: not Debug.
pub struct PreparedIcloudSend {
    mailbox: MailboxKey,
    login: icloud_mail::IcloudLogin,
    recipients: Vec<String>,
    mime: Vec<u8>,
    message_id: String,
    thread: String,
}

/// Sends from iCloud inboxes.
pub struct IcloudSender<L> {
    gateway: IcloudMailboxGateway<L>,
    smtp: SmtpEndpoint,
    db: PgPool,
}

impl<L> Clone for IcloudSender<L> {
    fn clone(&self) -> Self {
        Self {
            gateway: self.gateway.clone(),
            smtp: self.smtp.clone(),
            db: self.db.clone(),
        }
    }
}

impl<L: IcloudLogins> IcloudSender<L> {
    /// A sender over `gateway`'s logins and sessions, submitting to `smtp`.
    pub fn new(gateway: IcloudMailboxGateway<L>, smtp: SmtpEndpoint, db: PgPool) -> Self {
        Self { gateway, smtp, db }
    }

    async fn mailbox(&self, link_id: Uuid) -> Result<MailboxKey, EmailApiError> {
        let row = sqlx::query!(
            r#"SELECT sync_generation, grant_generation AS "grant_generation!" FROM email_links
               WHERE id = $1 AND provider = 'ICLOUD' AND is_sync_active AND grant_generation IS NOT NULL"#,
            link_id
        )
        .fetch_optional(&self.db)
        .await
        .map_err(|_| EmailApiError::Transient {
            message: "the inbox could not be read".into(),
        })?
        .ok_or(EmailApiError::AuthRequired)?;
        Ok(MailboxKey {
            link_id,
            sync_generation: row.sync_generation,
            grant_generation: row.grant_generation,
        })
    }

    /// Everything a send needs before SMTP: the inbox, its login, the
    /// recipients and the MIME. A failure here sent nothing, so it is retried
    /// or failed as a preparation error, never reconciled.
    pub async fn prepare(
        &self,
        link_id: Uuid,
        request: &SendRequest,
    ) -> Result<PreparedIcloudSend, EmailApiError> {
        let mailbox = self.mailbox(link_id).await?;
        let login = self.gateway.logins.login(mailbox).await?;
        let mut request = request.clone();
        let message_id = match request.message_id.clone() {
            Some(id) => id,
            None => {
                let domain = login
                    .address
                    .rsplit_once('@')
                    .map_or("icloud.com", |(_, domain)| domain);
                let id = format!("{}@{domain}", Uuid::now_v7());
                request.message_id = Some(id.clone());
                id
            }
        };
        Ok(PreparedIcloudSend {
            mailbox,
            recipients: recipients(&request),
            mime: smtp_mime(&request)?,
            thread: thread_of(&request, &message_id),
            message_id,
            login,
        })
    }

    /// Submits a prepared message and files its Sent copy. A message accepted
    /// by SMTP is reported sent even when filing the copy fails: sync then
    /// reads the copy back under its own id.
    pub async fn submit(&self, prepared: PreparedIcloudSend) -> Result<SentIds, EmailApiError> {
        let span = tracing::info_span!(
            "icloud.send",
            mailbox.link_id = %prepared.mailbox.link_id,
            icloud.recipients = prepared.recipients.len(),
            icloud.filed = tracing::field::Empty,
        );
        async {
            match smtp::submit(
                &self.smtp,
                &prepared.login,
                &prepared.recipients,
                &prepared.mime,
            )
            .await
            {
                Ok(()) => {}
                Err(SmtpError::Rejected) => {
                    self.gateway.logins.refused(prepared.mailbox).await;
                    return Err(EmailApiError::AuthRequired);
                }
                Err(error) => return Err(submission_error(error)),
            }
            let filed = self
                .file_sent_copy(prepared.mailbox, &prepared.message_id, &prepared.mime)
                .await;
            tracing::Span::current().record("icloud.filed", filed.is_ok());
            let provider_message_id = match filed {
                Ok(reference) => reference.encode()?.into(),
                Err(error) => {
                    tracing::warn!(error = ?error, "the sent message's copy was not filed");
                    format!("smtp:{}", prepared.message_id)
                }
            };
            Ok(SentIds {
                provider_message_id,
                provider_thread_id: prepared.thread,
            })
        }
        .instrument(span)
        .await
    }

    /// [`Self::prepare`] then [`Self::submit`].
    pub async fn send(
        &self,
        link_id: Uuid,
        request: &SendRequest,
    ) -> Result<SentIds, EmailApiError> {
        let prepared = self.prepare(link_id, request).await?;
        self.submit(prepared).await
    }

    /// The Sent copy of a message submitted earlier, by its Message-ID.
    pub async fn find_sent(
        &self,
        link_id: Uuid,
        message_id: &str,
        thread: &str,
    ) -> Result<Option<SentIds>, EmailApiError> {
        let mailbox = self.mailbox(link_id).await?;
        let mut pooled = self.gateway.checkout(mailbox).await?;
        let result = async {
            let session = &mut pooled.session;
            let folder = sent_folder(session).await?;
            let state = mailbox::examine(session, &folder).await?;
            Ok(mailbox::find_by_message_id(session, message_id)
                .await?
                .map(|uid| MessageRef {
                    folder,
                    uid_validity: state.uid_validity,
                    uid,
                }))
        }
        .await;
        let found = self.gateway.finish(mailbox, pooled, result).await?;
        found
            .map(|reference| {
                Ok(SentIds {
                    provider_message_id: reference.encode()?.into(),
                    provider_thread_id: thread.to_owned(),
                })
            })
            .transpose()
    }

    async fn file_sent_copy(
        &self,
        mailbox: MailboxKey,
        message_id: &str,
        mime: &[u8],
    ) -> Result<MessageRef, EmailApiError> {
        let mut pooled = self.gateway.checkout(mailbox).await?;
        let result = async {
            let session = &mut pooled.session;
            let folder = sent_folder(session).await?;
            mailbox::examine(session, &folder).await?;
            if mailbox::find_by_message_id(session, message_id)
                .await?
                .is_none()
            {
                mailbox::append_seen(session, &folder, mime).await?;
            }
            // Examine again: the append is visible to a fresh selection.
            let state = mailbox::examine(session, &folder).await?;
            let uid = mailbox::find_by_message_id(session, message_id)
                .await?
                .ok_or_else(|| ImapError::Unavailable("filed copy not found".into()))?;
            Ok(MessageRef {
                folder,
                uid_validity: state.uid_validity,
                uid,
            })
        }
        .await;
        self.gateway.finish(mailbox, pooled, result).await
    }
}

async fn sent_folder(session: &mut icloud_mail::ImapSession) -> Result<String, ImapError> {
    Ok(mailbox::folders(session)
        .await?
        .into_iter()
        .find(|folder| folder.folder_use == FolderUse::Sent)
        .map_or_else(|| SENT_FALLBACK.to_owned(), |folder| folder.name))
}

/// The MIME every recipient receives: blind recipients ride only on the
/// envelope.
pub(crate) fn smtp_mime(request: &SendRequest) -> Result<Vec<u8>, EmailApiError> {
    let mut visible = request.clone();
    visible.message.bcc = None;
    visible.build_mime()
}

pub(crate) fn recipients(request: &SendRequest) -> Vec<String> {
    [
        request.message.to.as_deref(),
        request.message.cc.as_deref(),
        request.message.bcc.as_deref(),
    ]
    .into_iter()
    .flatten()
    .flatten()
    .map(|contact| contact.email.clone())
    .collect()
}

/// The thread the message joins, named as sync names it: the root of its
/// References, else its parent, else itself.
pub(crate) fn thread_of(request: &SendRequest, message_id: &str) -> String {
    request
        .references
        .as_ref()
        .and_then(|references| references.first().cloned())
        .or_else(|| request.parent_message_id.clone())
        .map(|id| id.trim_matches(|c| c == '<' || c == '>').to_owned())
        .unwrap_or_else(|| message_id.to_owned())
}

fn submission_error(error: SmtpError) -> EmailApiError {
    match error {
        SmtpError::Rejected => EmailApiError::AuthRequired,
        SmtpError::Refused => EmailApiError::SendRejected {
            message: "iCloud Mail refused the message".into(),
        },
        SmtpError::InvalidAddress => EmailApiError::SendRejected {
            message: "a recipient address is invalid".into(),
        },
        SmtpError::Unavailable(_) => EmailApiError::Transient {
            message: "iCloud Mail did not confirm the send".into(),
        },
    }
}
