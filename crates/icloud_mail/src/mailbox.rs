//! Reading a mailbox over IMAP: its folders, the UIDs in a folder, and one
//! message's flags and raw source.

use std::collections::HashSet;

use async_imap::types::{Flag, NameAttribute};
use chrono::{DateTime, FixedOffset, NaiveDate};
use futures::TryStreamExt;

use crate::{ImapError, ImapSession};

/// A folder's special use, from RFC 6154 attributes or the name `INBOX`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FolderUse {
    /// Incoming mail.
    Inbox,
    /// Sent copies.
    Sent,
    /// Drafts.
    Drafts,
    /// Deleted mail.
    Trash,
    /// Junk mail.
    Junk,
    /// Archived mail.
    Archive,
    /// Anything else.
    Other,
}

/// One selectable folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Folder {
    /// The server's name for it, as `SELECT` takes it.
    pub name: String,
    /// The parent's name, when the hierarchy delimiter shows one.
    pub parent: Option<String>,
    /// Its special use.
    pub folder_use: FolderUse,
}

/// What `EXAMINE` reports about a folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FolderState {
    /// The UID epoch: a change means every UID in the folder is new.
    pub uid_validity: u32,
    /// The number of messages in the folder.
    pub exists: u32,
}

/// One message's state and source.
#[derive(Debug, Clone)]
pub struct FetchedMessage {
    /// Read.
    pub seen: bool,
    /// Flagged.
    pub flagged: bool,
    /// A draft.
    pub draft: bool,
    /// When the server received it.
    pub internal_date: Option<DateTime<FixedOffset>>,
    /// The full RFC 5322 source.
    pub source: Vec<u8>,
}

/// The session is already logged in, so any failure, a refused command
/// included, is one a retry may get past, not a bad password.
fn unavailable(error: async_imap::error::Error) -> ImapError {
    ImapError::Unavailable(error.to_string())
}

/// Every selectable folder.
pub async fn folders(session: &mut ImapSession) -> Result<Vec<Folder>, ImapError> {
    let names: Vec<_> = session
        .list(Some(""), Some("*"))
        .await
        .map_err(unavailable)?
        .try_collect()
        .await
        .map_err(unavailable)?;
    Ok(names
        .iter()
        .filter(|name| {
            !name
                .attributes()
                .iter()
                .any(|attribute| matches!(attribute, NameAttribute::NoSelect))
        })
        .map(|name| Folder {
            name: name.name().to_owned(),
            parent: name
                .delimiter()
                .filter(|delimiter| !delimiter.is_empty())
                .and_then(|delimiter| name.name().rsplit_once(delimiter))
                .map(|(parent, _)| parent.to_owned()),
            folder_use: folder_use(name.name(), name.attributes()),
        })
        .collect())
}

/// The special use a folder's name and attributes give it.
pub fn folder_use(name: &str, attributes: &[NameAttribute<'_>]) -> FolderUse {
    if name.eq_ignore_ascii_case("INBOX") {
        return FolderUse::Inbox;
    }
    attributes
        .iter()
        .find_map(|attribute| match attribute {
            NameAttribute::Sent => Some(FolderUse::Sent),
            NameAttribute::Drafts => Some(FolderUse::Drafts),
            NameAttribute::Trash => Some(FolderUse::Trash),
            NameAttribute::Junk => Some(FolderUse::Junk),
            NameAttribute::Archive => Some(FolderUse::Archive),
            _ => None,
        })
        .unwrap_or(FolderUse::Other)
}

/// Opens a folder read-only.
pub async fn examine(session: &mut ImapSession, folder: &str) -> Result<FolderState, ImapError> {
    let mailbox = session.examine(folder).await.map_err(unavailable)?;
    Ok(FolderState {
        uid_validity: mailbox
            .uid_validity
            .ok_or_else(|| ImapError::Unavailable("no UIDVALIDITY".into()))?,
        exists: mailbox.exists,
    })
}

/// The UIDs above `above` in the examined folder, at or after `since` when
/// given, in ascending order.
pub async fn uids(
    session: &mut ImapSession,
    above: u32,
    since: Option<NaiveDate>,
) -> Result<Vec<u32>, ImapError> {
    let mut query = format!("UID {}:*", above.saturating_add(1));
    if let Some(since) = since {
        query.push_str(&format!(" SINCE {}", since.format("%-d-%b-%Y")));
    }
    let found: HashSet<u32> = session.uid_search(query).await.map_err(unavailable)?;
    // `n:*` always matches the highest UID, even below `n`.
    let mut uids: Vec<u32> = found.into_iter().filter(|uid| *uid > above).collect();
    uids.sort_unstable();
    Ok(uids)
}

/// One message of the examined folder, or `None` when it is gone. Reading it
/// leaves it unread.
pub async fn fetch(
    session: &mut ImapSession,
    uid: u32,
) -> Result<Option<FetchedMessage>, ImapError> {
    let fetched: Vec<_> = session
        .uid_fetch(uid.to_string(), "(UID FLAGS INTERNALDATE BODY.PEEK[])")
        .await
        .map_err(unavailable)?
        .try_collect()
        .await
        .map_err(unavailable)?;
    let Some(message) = fetched.iter().find(|message| message.uid == Some(uid)) else {
        return Ok(None);
    };
    let Some(source) = message.body() else {
        return Ok(None);
    };
    let flags: Vec<Flag<'_>> = message.flags().collect();
    Ok(Some(FetchedMessage {
        seen: flags.contains(&Flag::Seen),
        flagged: flags.contains(&Flag::Flagged),
        draft: flags.contains(&Flag::Draft),
        internal_date: message.internal_date(),
        source: source.to_vec(),
    }))
}

/// The UID of the examined folder's message with this `Message-ID` (without
/// angle brackets), the highest when several match.
pub async fn find_by_message_id(
    session: &mut ImapSession,
    message_id: &str,
) -> Result<Option<u32>, ImapError> {
    if message_id.is_empty()
        || message_id
            .chars()
            .any(|c| c.is_control() || c == '"' || c == '\\' || c.is_whitespace())
    {
        return Ok(None);
    }
    let found: HashSet<u32> = session
        .uid_search(format!("HEADER Message-ID \"<{message_id}>\""))
        .await
        .map_err(unavailable)?;
    Ok(found.into_iter().max())
}

/// Stores a read copy of `source` in `folder`.
pub async fn append_seen(
    session: &mut ImapSession,
    folder: &str,
    source: &[u8],
) -> Result<(), ImapError> {
    session
        .append(folder, Some("(\\Seen)"), None, source)
        .await
        .map_err(unavailable)
}

/// A message's flags, as an iCloud client sees them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Flags {
    /// `\Seen`.
    pub seen: bool,
    /// `\Flagged`.
    pub flagged: bool,
    /// `\Draft`.
    pub draft: bool,
}

/// Opens a folder for writing.
pub async fn select(session: &mut ImapSession, folder: &str) -> Result<FolderState, ImapError> {
    let mailbox = session.select(folder).await.map_err(unavailable)?;
    Ok(FolderState {
        uid_validity: mailbox
            .uid_validity
            .ok_or_else(|| ImapError::Unavailable("no UIDVALIDITY".into()))?,
        exists: mailbox.exists,
    })
}

/// The flags of every message of the open folder with a UID from `low` to
/// `high`, by UID, ascending. A gone message is simply not listed.
pub async fn flags_between(
    session: &mut ImapSession,
    low: u32,
    high: u32,
) -> Result<Vec<(u32, Flags)>, ImapError> {
    if low == 0 || high < low {
        return Ok(Vec::new());
    }
    let fetched: Vec<_> = session
        .uid_fetch(format!("{low}:{high}"), "(UID FLAGS)")
        .await
        .map_err(unavailable)?
        .try_collect()
        .await
        .map_err(unavailable)?;
    let mut found: Vec<(u32, Flags)> = fetched
        .iter()
        .filter_map(|message| {
            // `n:m` also matches the highest UID when every UID is below `n`.
            let uid = message.uid.filter(|uid| (low..=high).contains(uid))?;
            let flags: Vec<Flag<'_>> = message.flags().collect();
            Some((
                uid,
                Flags {
                    seen: flags.contains(&Flag::Seen),
                    flagged: flags.contains(&Flag::Flagged),
                    draft: flags.contains(&Flag::Draft),
                },
            ))
        })
        .collect();
    found.sort_unstable_by_key(|(uid, _)| *uid);
    found.dedup_by_key(|(uid, _)| *uid);
    Ok(found)
}

/// The flags of one message of the open folder, or `None` when it is gone.
pub async fn flags(session: &mut ImapSession, uid: u32) -> Result<Option<Flags>, ImapError> {
    let fetched: Vec<_> = session
        .uid_fetch(uid.to_string(), "(UID FLAGS)")
        .await
        .map_err(unavailable)?
        .try_collect()
        .await
        .map_err(unavailable)?;
    Ok(fetched
        .iter()
        .find(|message| message.uid == Some(uid))
        .map(|message| {
            let flags: Vec<Flag<'_>> = message.flags().collect();
            Flags {
                seen: flags.contains(&Flag::Seen),
                flagged: flags.contains(&Flag::Flagged),
                draft: flags.contains(&Flag::Draft),
            }
        }))
}

/// A flag an iCloud client can set on a message.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StoredFlag {
    /// `\Seen`: read.
    Seen,
    /// `\Flagged`: starred.
    Flagged,
}

/// Sets or clears a flag on one message of the folder opened with [`select`].
pub async fn set_flag(
    session: &mut ImapSession,
    uid: u32,
    flag: StoredFlag,
    on: bool,
) -> Result<(), ImapError> {
    let name = match flag {
        StoredFlag::Seen => "\\Seen",
        StoredFlag::Flagged => "\\Flagged",
    };
    let query = format!("{}FLAGS.SILENT ({name})", if on { "+" } else { "-" });
    let _: Vec<_> = session
        .uid_store(uid.to_string(), query)
        .await
        .map_err(unavailable)?
        .try_collect()
        .await
        .map_err(unavailable)?;
    Ok(())
}

/// Where a moved message landed: its new folder's UID epoch and its UID there.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Moved {
    /// The destination's UIDVALIDITY.
    pub uid_validity: u32,
    /// The message's UID in the destination.
    pub uid: u32,
}

/// Moves one message of the folder opened with [`select`] to `destination`
/// and finds it there, or `None` when the message is already gone.
///
/// IMAP gives a moved message a new UID. It is read back from the
/// destination: the UIDs from the destination's `UIDNEXT` before the move,
/// narrowed by the message's `Message-ID` when it has one. A move whose copy
/// cannot be told apart from mail that arrived at the same moment fails as
/// unavailable rather than guessing.
pub async fn move_message(
    session: &mut ImapSession,
    uid: u32,
    destination: &str,
) -> Result<Option<Moved>, ImapError> {
    let header: Vec<_> = session
        .uid_fetch(uid.to_string(), "(UID BODY.PEEK[HEADER])")
        .await
        .map_err(unavailable)?
        .try_collect()
        .await
        .map_err(unavailable)?;
    let Some(found) = header.iter().find(|message| message.uid == Some(uid)) else {
        return Ok(None);
    };
    let message_id = found.header().and_then(message_id_header);
    let before = session
        .status(destination, "(UIDNEXT UIDVALIDITY)")
        .await
        .map_err(unavailable)?;
    let next = before
        .uid_next
        .ok_or_else(|| ImapError::Unavailable("no UIDNEXT".into()))?;
    session
        .uid_mv(uid.to_string(), destination)
        .await
        .map_err(unavailable)?;
    let state = examine(session, destination).await?;
    let mut query = format!("UID {next}:*");
    if let Some(id) = &message_id {
        query.push_str(&format!(" HEADER Message-ID \"<{id}>\""));
    }
    let arrived: HashSet<u32> = session.uid_search(query).await.map_err(unavailable)?;
    let mut arrived: Vec<u32> = arrived.into_iter().filter(|found| *found >= next).collect();
    arrived.sort_unstable();
    let uid = match (arrived.as_slice(), &message_id) {
        ([only], _) => *only,
        ([first, ..], Some(_)) => *first,
        _ => {
            return Err(ImapError::Unavailable(
                "the moved message could not be found in its new folder".into(),
            ));
        }
    };
    Ok(Some(Moved {
        uid_validity: state.uid_validity,
        uid,
    }))
}

/// The `Message-ID` of a header block, without angle brackets, when it is
/// safe to search for.
pub fn message_id_header(header: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(header);
    let mut value: Option<String> = None;
    for line in text.split("\r\n").flat_map(|line| line.split('\n')) {
        match &mut value {
            Some(folded) if line.starts_with([' ', '\t']) => folded.push_str(line.trim()),
            Some(_) => break,
            None => {
                if let Some((name, rest)) = line.split_once(':')
                    && name.trim().eq_ignore_ascii_case("message-id")
                {
                    value = Some(rest.trim().to_owned());
                }
            }
        }
    }
    let id = value?
        .trim()
        .trim_start_matches('<')
        .trim_end_matches('>')
        .to_owned();
    let searchable = !id.is_empty()
        && !id
            .chars()
            .any(|c| c.is_control() || c == '"' || c == '\\' || c.is_whitespace());
    searchable.then_some(id)
}
