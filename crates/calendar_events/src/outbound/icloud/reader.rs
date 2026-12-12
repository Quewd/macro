//! CalDAV reads behind the domain's [`IcloudCalendarReader`] port.

use crate::domain::icloud::{IcloudCalendarInfo, IcloudCalendarReader, IcloudChanges, IcloudEventRead};
use crate::domain::models::{CalendarGrantBinding, ProviderCalendarTarget};
use crate::domain::ports::{CalendarProviderError, CalendarProviderErrorKind};
use icloud_calendar::{CaldavClient, CaldavError, Fetched, resource_key};
use icloud_mail::IcloudLogin;

#[cfg(test)]
mod test;

/// Adds one page of a change listing to what earlier pages said: a later
/// page's word on a resource wins.
pub fn merge_page(
    changed: &mut std::collections::BTreeSet<String>,
    removed: &mut std::collections::BTreeSet<String>,
    page: &icloud_calendar::SyncPage,
) {
    for url in &page.removed {
        changed.remove(url);
        removed.insert(url.clone());
    }
    for member in &page.changed {
        removed.remove(&member.url);
        changed.insert(member.url.clone());
    }
}

/// Most change listings one round asks for before giving up.
const MAX_SYNC_PAGES: usize = 200;

/// The app-specific password of an iCloud link, read for each call and never
/// kept.
pub trait IcloudLogins: Send + Sync + 'static {
    /// The login of the link `binding` names, at exactly its generations; a
    /// revoked or replaced password is [`CalendarProviderErrorKind::ReauthRequired`].
    fn login(
        &self,
        binding: CalendarGrantBinding,
    ) -> impl Future<Output = Result<IcloudLogin, CalendarProviderError>> + Send;
}

/// [`IcloudCalendarReader`] over CalDAV.
pub struct CaldavCalendarReader<L> {
    client: CaldavClient,
    logins: L,
}

impl<L: IcloudLogins> CaldavCalendarReader<L> {
    /// A reader using `client` with the logins from `logins`.
    pub fn new(client: CaldavClient, logins: L) -> Self {
        Self { client, logins }
    }
}

/// The domain's failure kind for a CalDAV error. Only a refused password asks
/// the owner to reconnect.
pub fn provider_error(error: CaldavError) -> CalendarProviderError {
    let kind = match &error {
        CaldavError::Rejected => CalendarProviderErrorKind::ReauthRequired,
        CaldavError::TokenExpired => CalendarProviderErrorKind::SyncTokenExpired,
        CaldavError::Unavailable(_) => CalendarProviderErrorKind::Transient,
        CaldavError::NotFound | CaldavError::Refused(_) | CaldavError::Malformed(_) => {
            CalendarProviderErrorKind::Permanent
        }
    };
    CalendarProviderError::new(kind, error.to_string())
}

/// `#RRGGBB` from Apple's `#RRGGBB` or `#RRGGBBAA`; anything else is dropped.
pub fn color(apple: Option<&str>) -> Option<String> {
    let apple = apple?.trim();
    let hex = apple.strip_prefix('#')?;
    let valid = (hex.len() == 6 || hex.len() == 8) && hex.chars().all(|c| c.is_ascii_hexdigit());
    if !valid {
        return None;
    }
    Some(format!("#{}", hex.get(..6)?))
}

/// The calendar's zone, when it names one Quewd knows.
pub fn known_zone(tzid: Option<&str>) -> Option<chrono_tz::Tz> {
    tzid?.trim().parse().ok()
}

impl<L: IcloudLogins> IcloudCalendarReader for CaldavCalendarReader<L> {
    async fn calendars(
        &self,
        binding: CalendarGrantBinding,
    ) -> Result<Vec<IcloudCalendarInfo>, CalendarProviderError> {
        let login = self.logins.login(binding).await?;
        let calendars = self.client.calendars(&login).await.map_err(provider_error)?;
        Ok(calendars
            .into_iter()
            .map(|calendar| IcloudCalendarInfo {
                color: color(calendar.color.as_deref()),
                time_zone: known_zone(calendar.time_zone.as_deref()).map(|tz| tz.name().to_owned()),
                url: calendar.url,
                name: calendar.name,
                order: calendar.order,
            })
            .collect())
    }

    async fn changes(
        &self,
        binding: CalendarGrantBinding,
        calendar: &str,
        token: Option<&str>,
    ) -> Result<IcloudChanges, CalendarProviderError> {
        let login = self.logins.login(binding).await?;
        // A server that lists only part of the changes (507) is asked again
        // from its interim token until it lists the rest: a full listing
        // that stopped early would retire every event past the first part.
        let mut changed = std::collections::BTreeSet::new();
        let mut removed = std::collections::BTreeSet::new();
        let mut token = token.map(str::to_owned);
        for _ in 0..MAX_SYNC_PAGES {
            let page = self
                .client
                .sync(&login, calendar, token.as_deref())
                .await
                .map_err(provider_error)?;
            merge_page(&mut changed, &mut removed, &page);
            token = Some(page.token);
            if !page.truncated {
                return Ok(IcloudChanges {
                    changed: changed.into_iter().collect(),
                    removed: removed.into_iter().collect(),
                    token: token.unwrap_or_default(),
                });
            }
        }
        Err(CalendarProviderError::new(
            CalendarProviderErrorKind::Transient,
            "iCloud kept truncating the calendar's change listing",
        ))
    }

    async fn events(
        &self,
        binding: CalendarGrantBinding,
        target: &ProviderCalendarTarget,
        calendar_zone: Option<&str>,
        urls: &[String],
    ) -> Result<Vec<(String, IcloudEventRead)>, CalendarProviderError> {
        let login = self.logins.login(binding).await?;
        let fetched = self
            .client
            .multiget(&login, &target.provider_calendar_id, urls)
            .await
            .map_err(provider_error)?;
        reads(target, known_zone(calendar_zone), urls, fetched)
    }
}

/// One read per requested URL, in order, matched by [`icloud_calendar::resource_key`]
/// so either encoding of an href finds its event. Only the server's own 404
/// makes an event gone: one it left out fails the batch, to be read again.
pub fn reads(
    target: &ProviderCalendarTarget,
    zone: Option<chrono_tz::Tz>,
    urls: &[String],
    fetched: Vec<Fetched>,
) -> Result<Vec<(String, IcloudEventRead)>, CalendarProviderError> {
    let mut by_key: std::collections::HashMap<String, Fetched> = fetched
        .into_iter()
        .filter_map(|f| {
            let url = match &f {
                Fetched::Found(resource) => &resource.url,
                Fetched::Gone { url } => url,
            };
            resource_key(url).map(|key| (key, f))
        })
        .collect();
    urls.iter()
        .map(|url| {
            let fetched = resource_key(url).and_then(|key| by_key.remove(&key));
            let read = match fetched {
                None => {
                    return Err(CalendarProviderError::new(
                        CalendarProviderErrorKind::Transient,
                        "iCloud left a requested event out of its answer",
                    ));
                }
                Some(Fetched::Gone { .. }) => IcloudEventRead::Gone,
                // The listing's URL stays the event's id, so a later removal
                // in the listing finds it.
                Some(Fetched::Found(resource)) => match super::normalize::project(
                    target,
                    zone,
                    url,
                    resource.etag.as_deref(),
                    &resource.ics,
                ) {
                    Ok(projection) => IcloudEventRead::Read(Box::new(projection.upsert)),
                    Err(unreadable) => IcloudEventRead::Unreadable {
                        field: unreadable.field,
                    },
                },
            };
            Ok((url.clone(), read))
        })
        .collect()
}
