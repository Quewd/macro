//! The inbox a contact is known through, as the contacts crate records it.

use contacts::domain::models::list::{InboxProvider, InboxSource};
use models_email::service::link::{Link, UserProvider};

#[cfg(test)]
pub(crate) mod recording;
#[cfg(test)]
mod test;

/// The contacts list an inbox of this provider fills. iCloud inboxes have no
/// list of their own yet, so their correspondents join none.
pub fn inbox_provider(provider: UserProvider) -> Option<InboxProvider> {
    match provider {
        UserProvider::Gmail => Some(InboxProvider::Gmail),
        UserProvider::Outlook => Some(InboxProvider::Outlook),
        UserProvider::Icloud => None,
    }
}

/// The source of contacts read from `link`: its owner's directory, under this
/// inbox, so the rows go when the inbox is disconnected. `None` for a provider
/// whose inboxes have no contacts list.
pub fn inbox_source(link: &Link) -> Option<InboxSource> {
    Some(InboxSource {
        owner: link.macro_id.clone(),
        link_id: link.id,
        provider: inbox_provider(link.provider)?,
    })
}
