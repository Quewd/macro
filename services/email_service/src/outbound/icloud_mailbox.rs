//! iCloud Mail as a folder mailbox: the sync engine's `MailboxGateway` over
//! IMAP with the mailbox's app-specific password.
//!
//! A folder stream is a UID cursor. A round lists the UIDs above the last
//! checkpoint, newest first when asked, a page at a time; its checkpoint is
//! the highest UID it saw. A message's provider id names its folder, the
//! folder's UID epoch and its UID, so a moved message is a new message and an
//! epoch change makes every old id read as absent. Each new round rereads the
//! flags of the last [`RECHECK_SPAN`] UIDs below its checkpoint and compares
//! them with what the last round saw, so a read, star or deletion made on
//! another device (a move is a deletion here) reaches Quewd; older mail is not
//! rechecked.
//!
//! Commands write read and star back with IMAP flags and archive, trash and
//! junk as IMAP moves. A move gives the message a new UID in its new folder;
//! the write receipt names it, and the command queue follows it there.

use std::{collections::HashMap, sync::Arc};

use chrono::{DateTime, NaiveDate, TimeZone, Utc};
use email::domain::mailbox::{
    MailboxGateway, MailboxKey, commands::MailboxCommandGateway,
    credentials::{CredentialHealth, MailboxCredentialHealthRepository},
};
use email_api_client::domain::models::{
    Attention, EmailApiError, FolderRole, MailFolder, MailFolderCatalog, MailboxAccess,
    MailboxChangePage, MailboxMessage, MailboxOrganization, MailboxState, MessageAction,
    MessageWithCalendarParts, MessageWriteReceipt, ProviderId, RoundStart, StreamPosition,
    StreamToken,
};
use icloud_mail::{
    IcloudLogin, ImapEndpoint, ImapError, ImapSession,
    mailbox::{self, FetchedMessage, FolderUse, StoredFlag},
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

/// UIDs below a checkpoint whose flags and presence each round rechecks.
pub(crate) const RECHECK_SPAN: u32 = 1000;

/// The mailbox's address and password, read for each session.
pub trait IcloudLogins: Send + Sync + 'static {
    /// The login bound to the mailbox's current grant. `AuthRequired` when the
    /// grant is gone or refused.
    fn login(
        &self,
        mailbox: MailboxKey,
    ) -> impl Future<Output = Result<IcloudLogin, EmailApiError>> + Send;

    /// iCloud refused the stored login: the person must reconnect.
    fn refused(&self, _mailbox: MailboxKey) -> impl Future<Output = ()> + Send {
        std::future::ready(())
    }
}

/// Reads the login from the authentication service, and marks the mailbox
/// for reconnection when iCloud refuses it.
#[derive(Clone)]
pub struct IcloudLoginClient(
    pub authentication_service_client::AuthServiceClient,
    pub email::outbound::mailbox_pg::PgMailboxSync,
);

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

    async fn refused(&self, mailbox: MailboxKey) {
        let access = MailboxAccess {
            link_id: mailbox.link_id,
            sync_generation: mailbox.sync_generation,
            grant_generation: mailbox.grant_generation,
        };
        // Retried on the next refusal when the write fails.
        let _ = self
            .1
            .record(access, CredentialHealth::ReauthorizationRequired)
            .await
            .inspect_err(|error| tracing::warn!(error = ?error, "iCloud reauthorization not recorded"));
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
        let session = match icloud_mail::open(&self.endpoint, &login).await {
            Ok(session) => session,
            Err(ImapError::Rejected) => {
                self.logins.refused(mailbox).await;
                return Err(EmailApiError::AuthRequired);
            }
            Err(error) => return Err(provider_error(error)),
        };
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
        let mut position = position.map(Position::decode).transpose()?;
        let name = folder.as_str().to_owned();
        let (above, since) = Position::search(position.as_ref(), start);
        // A new round after a checkpoint rereads the recent mail below it.
        let recheck_from = position
            .as_ref()
            .filter(|position| position.round.is_none() && position.base > 0)
            .map(|position| {
                (
                    position.uid_validity,
                    position.base.saturating_sub(RECHECK_SPAN - 1).max(1),
                    position.base,
                )
            });
        let (state, uids, reread) = async {
            let mut pooled = self.checkout(mailbox).await?;
            let result = async {
                let state = mailbox::examine(&mut pooled.session, &name).await?;
                let reread = match recheck_from {
                    Some((uid_validity, low, high)) if uid_validity == state.uid_validity => Some((
                        low,
                        mailbox::flags_between(&mut pooled.session, low, high).await?,
                    )),
                    _ => None,
                };
                Ok((
                    state,
                    mailbox::uids(&mut pooled.session, above, since).await?,
                    reread,
                ))
            }
            .await;
            self.finish(mailbox, pooled, result).await
        }
        .instrument(span.clone())
        .await?;
        let found = match (reread, position.as_mut()) {
            (Some((low, now)), Some(position)) => {
                let found = recheck(&position.recent, low, &now);
                position.recent = found.recent.clone();
                Some(found)
            }
            _ => None,
        };
        let mut page = plan_page(folder, state.uid_validity, position, start, &uids)?;
        if let Some(found) = found {
            let reference = |uid: u32| {
                MessageRef {
                    folder: folder.as_str().to_owned(),
                    uid_validity: state.uid_validity,
                    uid,
                }
                .encode()
            };
            for uid in found.changed {
                page.changed.push(reference(uid)?);
            }
            for uid in found.removed {
                page.removed.push(reference(uid)?);
            }
        }
        span.record("icloud.changed", page.changed.len() + page.removed.len());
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

/// The iCloud mailboxes, logging in through the authentication service.
pub type IcloudMailboxes = IcloudMailboxGateway<IcloudLoginClient>;

impl IcloudMailboxes {
    /// iCloud mailbox access for `db`'s mailboxes, with their passwords read
    /// from the authentication service.
    pub fn connect(
        auth: authentication_service_client::AuthServiceClient,
        db: sqlx::PgPool,
    ) -> Self {
        Self::new(IcloudLoginClient(
            auth,
            email::outbound::mailbox_pg::PgMailboxSync::new(db)
                .for_provider(email::domain::models::UserProvider::Icloud),
        ))
    }
}

impl<L: IcloudLogins> IcloudMailboxGateway<L> {
    /// A message's original source, for "view original" and its attachments;
    /// `None` when it is gone.
    pub async fn source(
        &self,
        mailbox: MailboxKey,
        message: &ProviderId,
    ) -> Result<Option<Vec<u8>>, EmailApiError> {
        let Some(reference) = MessageRef::decode(message) else {
            return Ok(None);
        };
        let span = tracing::info_span!("icloud.mailbox.source", mailbox.link_id = %mailbox.link_id);
        async {
            let mut pooled = self.checkout(mailbox).await?;
            let result = async {
                let state = mailbox::examine(&mut pooled.session, &reference.folder).await?;
                if state.uid_validity != reference.uid_validity {
                    return Ok(None);
                }
                Ok(mailbox::fetch(&mut pooled.session, reference.uid)
                    .await?
                    .map(|fetched| fetched.source))
            }
            .await;
            self.finish(mailbox, pooled, result).await
        }
        .instrument(span)
        .await
    }
}

impl<L: IcloudLogins> MailboxCommandGateway for IcloudMailboxGateway<L> {
    /// An IMAP move gives the message a new UID in its new folder.
    const MOVES_RENAME_MESSAGES: bool = true;

    async fn organization(
        &self,
        mailbox: MailboxKey,
        message: &ProviderId,
        folders: &[MailFolder],
    ) -> Result<Option<MailboxOrganization>, EmailApiError> {
        let Some(reference) = MessageRef::decode(message) else {
            return Ok(None);
        };
        let span =
            tracing::info_span!("icloud.mailbox.organization", mailbox.link_id = %mailbox.link_id);
        let flags = async {
            let mut pooled = self.checkout(mailbox).await?;
            let result = async {
                let state = mailbox::examine(&mut pooled.session, &reference.folder).await?;
                if state.uid_validity != reference.uid_validity {
                    return Ok(None);
                }
                mailbox::flags(&mut pooled.session, reference.uid).await
            }
            .await;
            self.finish(mailbox, pooled, result).await
        }
        .instrument(span)
        .await?;
        let Some(flags) = flags else {
            return Ok(None);
        };
        let folder_id = ProviderId::new(reference.folder.clone())?;
        Ok(Some(organization(&flags, folder_id, folders)))
    }

    async fn apply(
        &self,
        mailbox: MailboxKey,
        message: &ProviderId,
        action: &MessageAction,
        _expected_version: Option<&str>,
    ) -> Result<MessageWriteReceipt, EmailApiError> {
        let reference = MessageRef::decode(message).ok_or(EmailApiError::NotFound)?;
        let write = imap_write(action)?;
        let span = tracing::info_span!("icloud.mailbox.apply", mailbox.link_id = %mailbox.link_id);
        let written = async {
            let mut pooled = self.checkout(mailbox).await?;
            let result = async {
                let state = mailbox::select(&mut pooled.session, &reference.folder).await?;
                if state.uid_validity != reference.uid_validity {
                    return Ok(None);
                }
                match &write {
                    ImapWrite::Flag(flag, on) => {
                        mailbox::set_flag(&mut pooled.session, reference.uid, *flag, *on).await?;
                        Ok(Some(reference.clone()))
                    }
                    ImapWrite::Move(destination) => Ok(mailbox::move_message(
                        &mut pooled.session,
                        reference.uid,
                        destination,
                    )
                    .await?
                    .map(|moved| MessageRef {
                        folder: destination.clone(),
                        uid_validity: moved.uid_validity,
                        uid: moved.uid,
                    })),
                }
            }
            .await;
            self.finish(mailbox, pooled, result).await
        }
        .instrument(span)
        .await?;
        let written = written.ok_or(EmailApiError::NotFound)?;
        Ok(MessageWriteReceipt {
            id: if written == reference {
                message.clone()
            } else {
                written.encode()?
            },
            version: None,
        })
    }
}

/// What the command queue sees of a message: its flags, and its folder's role.
pub(crate) fn organization(
    flags: &mailbox::Flags,
    folder_id: ProviderId,
    folders: &[MailFolder],
) -> MailboxOrganization {
    let role = MailFolder::effective_role(folders, Some(&folder_id));
    MailboxOrganization {
        state: MailboxState {
            is_read: flags.seen,
            is_flagged: flags.flagged,
            is_draft: flags.draft || role == FolderRole::Drafts,
            in_inbox: role == FolderRole::Inbox,
            in_trash: role == FolderRole::Trash,
            in_junk: role == FolderRole::Junk,
            attention: Attention::Unknown,
        },
        folder_id: Some(folder_id),
        tags: Vec::new(),
        version: None,
        is_sent: role == FolderRole::Sent,
    }
}

/// What a command writes over IMAP.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ImapWrite {
    /// Sets or clears a flag: read or star.
    Flag(StoredFlag, bool),
    /// Moves the message to the named folder: archive, trash, junk, restore.
    Move(String),
}

/// The IMAP write for a command. Categories are refused before they are
/// queued, and an inbox with no archive folder cannot archive; either
/// reaching here fails rather than guessing.
pub(crate) fn imap_write(action: &MessageAction) -> Result<ImapWrite, EmailApiError> {
    match action {
        MessageAction::SetRead(on) => Ok(ImapWrite::Flag(StoredFlag::Seen, *on)),
        MessageAction::SetFlagged(on) => Ok(ImapWrite::Flag(StoredFlag::Flagged, *on)),
        MessageAction::MoveToFolder(folder) => Ok(ImapWrite::Move(folder.as_str().to_owned())),
        MessageAction::Archive => Err(permanent("this iCloud Mail inbox has no archive folder")),
        MessageAction::SetTags(_) => Err(permanent("iCloud Mail has no categories")),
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
    /// The rechecked UIDs below `base` and their flags, as [`flag_bits`].
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub recent: Vec<(u32, u8)>,
}

/// `\Seen`, `\Flagged` and `\Draft` as bits 1, 2 and 4.
pub(crate) fn flag_bits(flags: &mailbox::Flags) -> u8 {
    u8::from(flags.seen) | u8::from(flags.flagged) << 1 | u8::from(flags.draft) << 2
}

/// The flags as a position records them.
pub(crate) fn recent_flags(now: &[(u32, mailbox::Flags)]) -> Vec<(u32, u8)> {
    now.iter().map(|(uid, flags)| (*uid, flag_bits(flags))).collect()
}

/// What a round's recheck found against the last round's.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Recheck {
    /// UIDs whose flags changed.
    pub changed: Vec<u32>,
    /// UIDs from `low` up that are gone.
    pub removed: Vec<u32>,
    /// What the next round compares against.
    pub recent: Vec<(u32, u8)>,
}

/// Compares the flags read now, for UIDs from `low` up, with the last round's.
pub(crate) fn recheck(before: &[(u32, u8)], low: u32, now: &[(u32, mailbox::Flags)]) -> Recheck {
    let recent = recent_flags(now);
    let current: HashMap<u32, u8> = recent.iter().copied().collect();
    let mut changed = Vec::new();
    let mut removed = Vec::new();
    for (uid, bits) in before.iter().copied().filter(|(uid, _)| *uid >= low) {
        match current.get(&uid) {
            None => removed.push(uid),
            Some(now) if *now != bits => changed.push(uid),
            Some(_) => {}
        }
    }
    Recheck {
        changed,
        removed,
        recent,
    }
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
    let recent = position
        .as_ref()
        .map(|position| position.recent.clone())
        .unwrap_or_default();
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
                recent,
            }
            .encode()?,
        )
    } else {
        StreamPosition::Checkpoint(
            Position {
                uid_validity,
                base: round.top,
                round: None,
                recent,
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

/// The message's leaf parts, depth first. An attachment's provider id is its
/// position in this list, so a download finds it again in the same source.
fn leaves<'a>(part: &'a ParsedMail<'a>, found: &mut Vec<&'a ParsedMail<'a>>) {
    if part.subparts.is_empty() {
        found.push(part);
    } else {
        for child in &part.subparts {
            leaves(child, found);
        }
    }
}

/// Whether a leaf is an attachment rather than a body.
fn is_attachment(part: &ParsedMail<'_>) -> bool {
    let mimetype = part.ctype.mimetype.to_ascii_lowercase();
    matches!(
        part.get_content_disposition().disposition,
        mailparse::DispositionType::Attachment
    ) || (!mimetype.starts_with("text/") && !mimetype.starts_with("multipart/"))
}

fn collect_bodies(mail: &ParsedMail<'_>, bodies: &mut Bodies) {
    let mut parts = Vec::new();
    leaves(mail, &mut parts);
    for part in parts {
        let mimetype = part.ctype.mimetype.to_ascii_lowercase();
        if is_attachment(part) {
            bodies.has_attachments = true;
        } else if mimetype == "text/plain" && bodies.text.is_none() {
            bodies.text = part.get_body().ok();
        } else if mimetype == "text/html" && bodies.html.is_none() {
            bodies.html = part.get_body().ok();
        }
    }
}

/// The attachments of a parsed message, each named by its leaf position.
fn attachments(mail: &ParsedMail<'_>) -> Vec<models_email::email::service::attachment::Attachment> {
    let mut parts = Vec::new();
    leaves(mail, &mut parts);
    parts
        .into_iter()
        .enumerate()
        .filter(|(_, part)| is_attachment(part))
        .map(|(index, part)| {
            let disposition = part.get_content_disposition();
            let filename = disposition
                .params
                .get("filename")
                .or_else(|| part.ctype.params.get("name"))
                .cloned();
            let content_id = part
                .headers
                .get_first_value("Content-ID")
                .map(|id| id.trim().trim_start_matches('<').trim_end_matches('>').to_owned())
                .filter(|id| !id.is_empty());
            models_email::email::service::attachment::Attachment {
                reference_url: None,
                db_id: Uuid::now_v7(),
                provider_id: Some(format!("part-{index}")),
                data_url: None,
                filename,
                mime_type: Some(part.ctype.mimetype.to_ascii_lowercase()),
                size_bytes: part
                    .get_body_raw()
                    .ok()
                    .and_then(|bytes| i64::try_from(bytes.len()).ok()),
                sfs_id: None,
                content_id,
            }
        })
        .collect()
}

/// The decoded bytes of the attachment `part` names in a message's source.
pub(crate) fn attachment_bytes(source: &[u8], part: &str) -> Option<Vec<u8>> {
    let index: usize = part.strip_prefix("part-")?.parse().ok()?;
    let mail = mailparse::parse_mail(source).ok()?;
    let mut parts = Vec::new();
    leaves(&mail, &mut parts);
    parts
        .get(index)
        .filter(|part| is_attachment(part))
        .and_then(|part| part.get_body_raw().ok())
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
        attachments: attachments(&mail),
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
