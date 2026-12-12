//! iCloud Mail as a folder mailbox: the sync engine's `MailboxGateway` over
//! IMAP with the mailbox's app-specific password.
//!
//! A folder stream is a UID cursor. A round lists the UIDs above the last
//! checkpoint, newest first when asked, a page at a time; its checkpoint is
//! the highest UID it saw. A message's provider id names its folder, the
//! folder's UID epoch and its UID, so a moved message is a new message and an
//! epoch change makes every old id read as absent. Flag changes and
//! deletions of messages already read are not picked up by a later round.

use std::{collections::HashMap, sync::Arc};

use chrono::{DateTime, NaiveDate, TimeZone, Utc};
use email::domain::mailbox::{MailboxGateway, MailboxKey};
use email_api_client::domain::models::{
    Attention, EmailApiError, FolderRole, MailFolder, MailFolderCatalog, MailboxChangePage,
    MailboxMessage, MailboxState, MessageWithCalendarParts, ProviderId, RoundStart, StreamPosition,
    StreamToken,
};
use icloud_mail::{
    IcloudLogin, ImapEndpoint, ImapError, ImapSession,
    mailbox::{self, FetchedMessage, FolderUse},
};
use mailparse::{MailHeaderMap, ParsedMail};
use models_email::email::service::{address::ContactInfo, message::Message};
use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;
use tracing::Instrument;
use uuid::Uuid;

#[cfg(test)]
mod test;

/// UIDs listed per page of a round.
pub(crate) const PAGE_SIZE: usize = 200;

/// The mailbox's address and password, read for each session.
pub trait IcloudLogins: Send + Sync + 'static {
    /// The login bound to the mailbox's current grant. `AuthRequired` when the
    /// grant is gone or refused.
    fn login(
        &self,
        mailbox: MailboxKey,
    ) -> impl Future<Output = Result<IcloudLogin, EmailApiError>> + Send;
}

/// Reads the login from the authentication service.
#[derive(Clone)]
pub struct IcloudLoginClient(pub authentication_service_client::AuthServiceClient);

impl IcloudLogins for IcloudLoginClient {
    async fn login(&self, mailbox: MailboxKey) -> Result<IcloudLogin, EmailApiError> {
        use authentication_service_client::error::AuthServiceClientError;
        let response = self
            .0
            .get_icloud_login(
                mailbox.link_id,
                mailbox.grant_generation,
                mailbox.sync_generation,
            )
            .await
            .map_err(|error| match error {
                AuthServiceClientError::Unauthorized | AuthServiceClientError::NotFound => {
                    EmailApiError::AuthRequired
                }
                _ => EmailApiError::CredentialsUnavailable {
                    message: "the iCloud login could not be read".into(),
                },
            })?;
        IcloudLogin::new(&response.address, &response.password)
            .map_err(|_| EmailApiError::AuthRequired)
    }
}

/// One logged-in session per mailbox, reused across calls; a session that
/// failed a command is dropped and the next call logs in again.
pub struct IcloudMailboxGateway<L> {
    pub(crate) logins: Arc<L>,
    endpoint: ImapEndpoint,
    sessions: Arc<Mutex<HashMap<Uuid, Pooled>>>,
}

impl<L> Clone for IcloudMailboxGateway<L> {
    fn clone(&self) -> Self {
        Self {
            logins: Arc::clone(&self.logins),
            endpoint: self.endpoint.clone(),
            sessions: Arc::clone(&self.sessions),
        }
    }
}

pub(crate) struct Pooled {
    grant_generation: i64,
    address: String,
    pub(crate) session: ImapSession,
}

impl<L: IcloudLogins> IcloudMailboxGateway<L> {
    /// A gateway to iCloud Mail.
    pub fn new(logins: L) -> Self {
        Self::with_endpoint(logins, ImapEndpoint::icloud())
    }

    /// A gateway to another IMAP server, for tests.
    pub fn with_endpoint(logins: L, endpoint: ImapEndpoint) -> Self {
        Self {
            logins: Arc::new(logins),
            endpoint,
            sessions: Arc::default(),
        }
    }

    pub(crate) async fn checkout(&self, mailbox: MailboxKey) -> Result<Pooled, EmailApiError> {
        let pooled = self.sessions.lock().await.remove(&mailbox.link_id);
        if let Some(pooled) = pooled
            && pooled.grant_generation == mailbox.grant_generation
        {
            return Ok(pooled);
        }
        let login = self.logins.login(mailbox).await?;
        let session = icloud_mail::open(&self.endpoint, &login)
            .await
            .map_err(provider_error)?;
        Ok(Pooled {
            grant_generation: mailbox.grant_generation,
            address: login.address,
            session,
        })
    }

    async fn checkin(&self, mailbox: MailboxKey, pooled: Pooled) {
        self.sessions.lock().await.insert(mailbox.link_id, pooled);
    }

    /// Keeps the session only when its work succeeded: a failed command can
    /// leave a session mid-response.
    pub(crate) async fn finish<T>(
        &self,
        mailbox: MailboxKey,
        pooled: Pooled,
        result: Result<T, ImapError>,
    ) -> Result<T, EmailApiError> {
        match result {
            Ok(value) => {
                self.checkin(mailbox, pooled).await;
                Ok(value)
            }
            Err(error) => Err(provider_error(error)),
        }
    }
}

fn provider_error(error: ImapError) -> EmailApiError {
    match error {
        ImapError::Rejected => EmailApiError::AuthRequired,
        ImapError::Unavailable(_) => EmailApiError::Transient {
            message: "iCloud Mail is unavailable".into(),
        },
    }
}

impl<L: IcloudLogins> MailboxGateway for IcloudMailboxGateway<L> {
    async fn folders(&self, mailbox: MailboxKey) -> Result<MailFolderCatalog, EmailApiError> {
        let span = tracing::info_span!(
            "icloud.mailbox.folders",
            mailbox.link_id = %mailbox.link_id,
            icloud.folders = tracing::field::Empty,
        );
        let folders = async {
            let mut pooled = self.checkout(mailbox).await?;
            let result = mailbox::folders(&mut pooled.session).await;
            self.finish(mailbox, pooled, result).await
        }
        .instrument(span.clone())
        .await?;
        span.record("icloud.folders", folders.len());
        catalog(folders).map(MailFolderCatalog::Folders)
    }

    async fn changes(
        &self,
        mailbox: MailboxKey,
        folder: &ProviderId,
        position: Option<&StreamToken>,
        start: RoundStart,
    ) -> Result<MailboxChangePage, EmailApiError> {
        let span = tracing::info_span!(
            "icloud.mailbox.changes",
            mailbox.link_id = %mailbox.link_id,
            icloud.changed = tracing::field::Empty,
        );
        let position = position.map(Position::decode).transpose()?;
        let name = folder.as_str().to_owned();
        let (above, since) = Position::search(position.as_ref(), start);
        let (state, uids) = async {
            let mut pooled = self.checkout(mailbox).await?;
            let result = async {
                let state = mailbox::examine(&mut pooled.session, &name).await?;
                Ok((
                    state,
                    mailbox::uids(&mut pooled.session, above, since).await?,
                ))
            }
            .await;
            self.finish(mailbox, pooled, result).await
        }
        .instrument(span.clone())
        .await?;
        let page = plan_page(folder, state.uid_validity, position, start, &uids)?;
        span.record("icloud.changed", page.changed.len());
        Ok(page)
    }

    async fn message(
        &self,
        mailbox: MailboxKey,
        message: &ProviderId,
        folders: &[MailFolder],
    ) -> Result<Option<MailboxMessage>, EmailApiError> {
        let span =
            tracing::info_span!("icloud.mailbox.message", mailbox.link_id = %mailbox.link_id);
        let Some(reference) = MessageRef::decode(message) else {
            return Ok(None);
        };
        let folder = reference.folder.clone();
        let fetched = async {
            let mut pooled = self.checkout(mailbox).await?;
            let address = pooled.address.clone();
            let result = async {
                let state = mailbox::examine(&mut pooled.session, &folder).await?;
                if state.uid_validity != reference.uid_validity {
                    return Ok(None);
                }
                Ok(mailbox::fetch(&mut pooled.session, reference.uid)
                    .await?
                    .map(|fetched| (fetched, address)))
            }
            .await;
            self.finish(mailbox, pooled, result).await
        }
        .instrument(span)
        .await?;
        let Some((fetched, address)) = fetched else {
            return Ok(None);
        };
        normalize(
            &fetched,
            message,
            &reference,
            mailbox.link_id,
            &address,
            folders,
        )
        .map(Some)
    }

    async fn admitted_requests(&self, _mailbox: MailboxKey) -> Option<u64> {
        None
    }
}

fn catalog(folders: Vec<mailbox::Folder>) -> Result<Vec<MailFolder>, EmailApiError> {
    let names: std::collections::HashSet<&str> =
        folders.iter().map(|folder| folder.name.as_str()).collect();
    folders
        .iter()
        .map(|folder| {
            Ok(MailFolder {
                id: ProviderId::new(folder.name.clone())?,
                parent_id: folder
                    .parent
                    .as_deref()
                    .filter(|parent| names.contains(parent))
                    .map(ProviderId::new)
                    .transpose()?,
                name: folder.name.clone(),
                role: match folder.folder_use {
                    FolderUse::Inbox => FolderRole::Inbox,
                    FolderUse::Sent => FolderRole::Sent,
                    FolderUse::Drafts => FolderRole::Drafts,
                    FolderUse::Trash => FolderRole::Trash,
                    FolderUse::Junk => FolderRole::Junk,
                    FolderUse::Archive => FolderRole::Archive,
                    FolderUse::Other => FolderRole::Other,
                },
                has_children: folders
                    .iter()
                    .any(|child| child.parent.as_deref() == Some(folder.name.as_str())),
                total_items: None,
            })
        })
        .collect()
}

/// Where a message lives: its folder, the folder's UID epoch, its UID.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct MessageRef {
    pub folder: String,
    pub uid_validity: u32,
    pub uid: u32,
}

impl MessageRef {
    pub fn encode(&self) -> Result<ProviderId, EmailApiError> {
        let text = serde_json::to_string(&(&self.folder, self.uid_validity, self.uid))
            .map_err(|_| permanent("message id does not serialize"))?;
        ProviderId::new(text)
    }

    pub fn decode(id: &ProviderId) -> Option<Self> {
        let (folder, uid_validity, uid): (String, u32, u32) =
            serde_json::from_str(id.as_str()).ok()?;
        Some(Self {
            folder,
            uid_validity,
            uid,
        })
    }
}

/// A folder stream's cursor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Position {
    /// The folder's UID epoch the cursor counts in.
    pub uid_validity: u32,
    /// Every UID at or below this was listed by an earlier round.
    pub base: u32,
    /// The round in progress, when a page is left.
    pub round: Option<Round>,
}

/// A round's remaining UIDs: those above `base`, at or below `top`, and on
/// the unread side of `next`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Round {
    pub top: u32,
    pub newest_first: bool,
    /// Ascending: the last UID listed. Newest first: the lowest UID listed.
    pub next: u32,
    pub since: Option<NaiveDate>,
}

impl Position {
    fn decode(token: &StreamToken) -> Result<Self, EmailApiError> {
        serde_json::from_str(token.expose()).map_err(|_| EmailApiError::OutdatedCursor)
    }

    fn encode(&self) -> Result<StreamToken, EmailApiError> {
        serde_json::to_string(self)
            .map(StreamToken::new)
            .map_err(|_| permanent("stream position does not serialize"))
    }

    /// The search a call makes: UIDs above the last checkpoint, received
    /// since the round's date.
    fn search(position: Option<&Self>, start: RoundStart) -> (u32, Option<NaiveDate>) {
        let base = position.map_or(0, |position| position.base);
        let since = match position {
            Some(Position {
                round: Some(round), ..
            }) => round.since,
            Some(Position { round: None, .. }) | None => match start {
                RoundStart::ReceivedSince(at) => Some(at.date_naive()),
                RoundStart::Unordered | RoundStart::NewestFirst => None,
            },
        };
        (base, since)
    }
}

/// The next page of a folder's round, from the UIDs the search found.
pub(crate) fn plan_page(
    folder: &ProviderId,
    uid_validity: u32,
    position: Option<Position>,
    start: RoundStart,
    uids: &[u32],
) -> Result<MailboxChangePage, EmailApiError> {
    if position
        .as_ref()
        .is_some_and(|position| position.uid_validity != uid_validity)
    {
        return Err(EmailApiError::OutdatedCursor);
    }
    let base = position.as_ref().map_or(0, |position| position.base);
    let round = match position.and_then(|position| position.round) {
        Some(round) => round,
        None => {
            let top = uids.iter().copied().max().unwrap_or(base).max(base);
            let newest_first = matches!(start, RoundStart::NewestFirst);
            Round {
                top,
                newest_first,
                next: if newest_first {
                    top.saturating_add(1)
                } else {
                    base
                },
                since: Position::search(None, start).1,
            }
        }
    };
    let remaining: Vec<u32> = uids
        .iter()
        .copied()
        .filter(|uid| *uid > base && *uid <= round.top)
        .filter(|uid| {
            if round.newest_first {
                *uid < round.next
            } else {
                *uid > round.next
            }
        })
        .collect();
    let page: Vec<u32> = if round.newest_first {
        remaining.iter().rev().take(PAGE_SIZE).copied().collect()
    } else {
        remaining.iter().take(PAGE_SIZE).copied().collect()
    };
    let changed = page
        .iter()
        .map(|uid| {
            MessageRef {
                folder: folder.as_str().to_owned(),
                uid_validity,
                uid: *uid,
            }
            .encode()
        })
        .collect::<Result<Vec<_>, _>>()?;
    let next_position = if remaining.len() > page.len() {
        let next = if round.newest_first {
            page.iter().copied().min()
        } else {
            page.iter().copied().max()
        }
        .unwrap_or(round.next);
        StreamPosition::Continue(
            Position {
                uid_validity,
                base,
                round: Some(Round { next, ..round }),
            }
            .encode()?,
        )
    } else {
        StreamPosition::Checkpoint(
            Position {
                uid_validity,
                base: round.top,
                round: None,
            }
            .encode()?,
        )
    };
    Ok(MailboxChangePage {
        changed,
        removed: Vec::new(),
        position: next_position,
        reader_revision: 1,
    })
}

fn permanent(message: &str) -> EmailApiError {
    EmailApiError::Permanent {
        message: message.into(),
    }
}

fn header(mail: &ParsedMail<'_>, name: &str) -> Option<String> {
    mail.headers
        .get_first_value(name)
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

fn message_ids(value: &str) -> Vec<String> {
    value
        .split(|c: char| c.is_whitespace() || c == ',')
        .map(|part| part.trim_matches(|c| c == '<' || c == '>'))
        .filter(|part| !part.is_empty())
        .map(str::to_owned)
        .collect()
}

fn contacts(mail: &ParsedMail<'_>, name: &str) -> Vec<ContactInfo> {
    let Some(raw) = mail.headers.get_first_header(name) else {
        return Vec::new();
    };
    let Ok(list) = mailparse::addrparse_header(raw) else {
        return Vec::new();
    };
    list.iter()
        .flat_map(|address| match address {
            mailparse::MailAddr::Single(single) => vec![single.clone()],
            mailparse::MailAddr::Group(group) => group.addrs.clone(),
        })
        .filter(|single| !single.addr.trim().is_empty())
        .map(|single| ContactInfo {
            email: single.addr,
            name: single.display_name.filter(|name| !name.trim().is_empty()),
            photo_url: None,
        })
        .collect()
}

#[derive(Default)]
struct Bodies {
    text: Option<String>,
    html: Option<String>,
    has_attachments: bool,
}

fn collect_bodies(part: &ParsedMail<'_>, bodies: &mut Bodies) {
    if !part.subparts.is_empty() {
        for child in &part.subparts {
            collect_bodies(child, bodies);
        }
        return;
    }
    let attachment = matches!(
        part.get_content_disposition().disposition,
        mailparse::DispositionType::Attachment
    );
    let mimetype = part.ctype.mimetype.to_ascii_lowercase();
    if attachment {
        bodies.has_attachments = true;
    } else if mimetype == "text/plain" && bodies.text.is_none() {
        bodies.text = part.get_body().ok();
    } else if mimetype == "text/html" && bodies.html.is_none() {
        bodies.html = part.get_body().ok();
    } else if !mimetype.starts_with("text/") && !mimetype.starts_with("multipart/") {
        bodies.has_attachments = true;
    }
}

/// The provider-neutral snapshot of one fetched message.
pub(crate) fn normalize(
    fetched: &FetchedMessage,
    id: &ProviderId,
    reference: &MessageRef,
    link_id: Uuid,
    address: &str,
    folders: &[MailFolder],
) -> Result<MailboxMessage, EmailApiError> {
    let mail = mailparse::parse_mail(&fetched.source)
        .map_err(|_| permanent("the message source does not parse"))?;
    let folder_id = ProviderId::new(reference.folder.clone())?;
    let role = MailFolder::effective_role(folders, Some(&folder_id));
    let state = MailboxState {
        is_read: fetched.seen,
        is_flagged: fetched.flagged,
        is_draft: fetched.draft || role == FolderRole::Drafts,
        in_inbox: role == FolderRole::Inbox,
        in_trash: role == FolderRole::Trash,
        in_junk: role == FolderRole::Junk,
        attention: Attention::Unknown,
    };
    let mut bodies = Bodies::default();
    collect_bodies(&mail, &mut bodies);
    let body_html_sanitized = bodies.html.as_deref().map(email_utils::sanitize_email_html);
    let body_text = bodies.text.or_else(|| {
        body_html_sanitized
            .as_deref()
            .and_then(email_utils::body_parsed::html_to_plaintext)
    });
    let subject = header(&mail, "Subject");
    let snippet = email_utils::body_replyless::reply_snippet(
        subject.as_deref(),
        body_html_sanitized.as_deref(),
        body_text.as_deref(),
    );
    let global_id = header(&mail, "Message-ID").and_then(|value| message_ids(&value).pop());
    // A thread is named by its first message: the root of References, else
    // the parent, else this message itself.
    let thread = header(&mail, "References")
        .and_then(|value| message_ids(&value).into_iter().next())
        .or_else(|| header(&mail, "In-Reply-To").and_then(|value| message_ids(&value).pop()))
        .or_else(|| global_id.clone())
        .unwrap_or_else(|| id.as_str().to_owned());
    let sent_at = header(&mail, "Date")
        .and_then(|value| mailparse::dateparse(&value).ok())
        .and_then(|seconds| Utc.timestamp_opt(seconds, 0).single());
    let received_at: Option<DateTime<Utc>> = fetched.internal_date.map(|at| at.with_timezone(&Utc));
    let from = contacts(&mail, "From").into_iter().next();
    let is_sent = role == FolderRole::Sent
        || (!state.is_draft
            && from
                .as_ref()
                .is_some_and(|from| from.email.eq_ignore_ascii_case(address)));
    let headers: Vec<serde_json::Value> = mail
        .headers
        .iter()
        .map(|header| serde_json::json!({"name": header.get_key(), "value": header.get_value()}))
        .collect();
    let now = Utc::now();
    let message = Message {
        db_id: Uuid::now_v7(),
        provider_id: Some(id.as_str().to_owned()),
        thread_db_id: Uuid::now_v7(),
        provider_thread_id: Some(thread),
        replying_to_id: None,
        global_id,
        link_id,
        subject,
        snippet,
        provider_history_id: None,
        internal_date_ts: received_at.or(sent_at),
        sent_at,
        size_estimate: i64::try_from(fetched.source.len()).ok(),
        is_read: state.is_read,
        is_starred: state.is_flagged,
        is_sent,
        is_draft: state.is_draft,
        scheduled_send_time: None,
        has_attachments: bodies.has_attachments,
        from,
        to: contacts(&mail, "To"),
        cc: contacts(&mail, "Cc"),
        bcc: contacts(&mail, "Bcc"),
        labels: Vec::new(),
        body_text,
        body_html_sanitized,
        body_macro: None,
        attachments: Vec::new(),
        attachments_draft: Vec::new(),
        attachments_forwarded: Vec::new(),
        headers_json: Some(serde_json::Value::Array(headers)),
        created_at: received_at.unwrap_or(now),
        updated_at: now,
    };
    Ok(MailboxMessage {
        draft_correlation: None,
        content: MessageWithCalendarParts {
            message,
            calendar_parts: Vec::new(),
        },
        calendar_parts_unavailable: false,
        state,
        folder_id: Some(folder_id),
        tags: Vec::new(),
        version: Some(format!(
            "{}{}{}",
            u8::from(fetched.seen),
            u8::from(fetched.flagged),
            u8::from(fetched.draft)
        )),
        draft_content: None,
    })
}
