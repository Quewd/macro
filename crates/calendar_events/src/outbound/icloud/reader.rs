//! CalDAV reads behind the domain's [`IcloudCalendarReader`] port.

use crate::domain::icloud::{
    IMPORT_BATCH, IcloudCalendarInfo, IcloudCalendarReader, IcloudChanges, IcloudDiscovery, IcloudEventRead,
    merge_changes,
};
use crate::domain::models::{CalendarGrantBinding, ProviderCalendarTarget};
use crate::domain::ports::{CalendarProviderError, CalendarProviderErrorKind};
use icloud_calendar::{CaldavClient, CaldavError, Fetched, resource_key};
use icloud_mail::IcloudLogin;

#[cfg(test)]
mod test;

// One import batch is one multiget.
const _: () = assert!(IMPORT_BATCH <= icloud_calendar::MULTIGET_LIMIT);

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
    ) -> Result<IcloudDiscovery, CalendarProviderError> {
        let login = self.logins.login(binding).await?;
        let listing = self.client.calendars(&login).await.map_err(provider_error)?;
        Ok(IcloudDiscovery {
            calendars: listing
                .calendars
                .into_iter()
                .map(|calendar| IcloudCalendarInfo {
                    color: color(calendar.color.as_deref()),
                    time_zone: known_zone(calendar.time_zone.as_deref())
                        .map(|tz| tz.name().to_owned()),
                    url: calendar.url,
                    name: calendar.name,
                    order: calendar.order,
                })
                .collect(),
            undescribed: listing.undescribed,
        })
    }

    async fn changes(
        &self,
        binding: CalendarGrantBinding,
        calendar: &str,
        token: Option<&str>,
    ) -> Result<IcloudChanges, CalendarProviderError> {
        let login = self.logins.login(binding).await?;
        let page = self
            .client
            .sync(&login, calendar, token)
            .await
            .map_err(provider_error)?;
        let mut changes = IcloudChanges {
            changed: vec![],
            removed: vec![],
            token: String::new(),
            truncated: false,
        };
        // The client spells each URL one way, so merging drops repeats.
        merge_changes(
            &mut changes,
            IcloudChanges {
                changed: page.changed.into_iter().map(|member| member.url).collect(),
                removed: page.removed,
                token: page.token,
                truncated: page.truncated,
            },
        );
        Ok(changes)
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
        Ok(reads(target, known_zone(calendar_zone), urls, fetched))
    }
}

/// One read per requested URL, in order, matched by [`icloud_calendar::resource_key`]
/// so either encoding of an href finds its event. Only the server's own 404
/// makes an event gone; one it left out or refused is omitted.
pub fn reads(
    target: &ProviderCalendarTarget,
    zone: Option<chrono_tz::Tz>,
    urls: &[String],
    fetched: Vec<Fetched>,
) -> Vec<(String, IcloudEventRead)> {
    let mut by_key: std::collections::HashMap<String, Fetched> = fetched
        .into_iter()
        .filter_map(|f| {
            let url = match &f {
                Fetched::Found(resource) => &resource.url,
                Fetched::Gone { url } | Fetched::Failed { url, .. } => url,
            };
            resource_key(url).map(|key| (key, f))
        })
        .collect();
    urls.iter()
        .map(|url| {
            let fetched = resource_key(url).and_then(|key| by_key.remove(&key));
            let read = match fetched {
                None | Some(Fetched::Failed { .. }) => IcloudEventRead::Omitted,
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
            (url.clone(), read)
        })
        .collect()
}
