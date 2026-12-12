//! CalDAV reads behind the domain's [`IcloudCalendarReader`] port.

use crate::domain::icloud::{IcloudCalendarInfo, IcloudCalendarReader, IcloudChanges, IcloudEventRead};
use crate::domain::models::{CalendarGrantBinding, ProviderCalendarTarget};
use crate::domain::ports::{CalendarProviderError, CalendarProviderErrorKind};
use icloud_calendar::{CaldavClient, CaldavError};
use icloud_mail::IcloudLogin;

#[cfg(test)]
mod test;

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
        let page = self
            .client
            .sync(&login, calendar, token)
            .await
            .map_err(provider_error)?;
        Ok(IcloudChanges {
            changed: page.changed.into_iter().map(|member| member.url).collect(),
            removed: page.removed,
            token: page.token,
        })
    }

    async fn events(
        &self,
        binding: CalendarGrantBinding,
        target: &ProviderCalendarTarget,
        calendar_zone: Option<&str>,
        urls: &[String],
    ) -> Result<Vec<(String, IcloudEventRead)>, CalendarProviderError> {
        let login = self.logins.login(binding).await?;
        let resources = self
            .client
            .multiget(&login, &target.provider_calendar_id, urls)
            .await
            .map_err(provider_error)?;
        Ok(reads(target, known_zone(calendar_zone), urls, resources))
    }
}

/// One read per requested URL, in order: a resource the server left out is
/// gone.
pub fn reads(
    target: &ProviderCalendarTarget,
    zone: Option<chrono_tz::Tz>,
    urls: &[String],
    resources: Vec<icloud_calendar::EventResource>,
) -> Vec<(String, IcloudEventRead)> {
    let mut by_url: std::collections::HashMap<String, icloud_calendar::EventResource> =
        resources.into_iter().map(|r| (r.url.clone(), r)).collect();
    urls.iter()
        .map(|url| {
            let read = match by_url.remove(url) {
                None => IcloudEventRead::Gone,
                Some(resource) => match super::normalize::project(
                    target,
                    zone,
                    &resource.url,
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
