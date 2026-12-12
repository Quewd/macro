//! The CalDAV reader's logins: an iCloud link's app-specific password, read
//! from the authentication service for each call and never kept.

use authentication_service_client::{AuthServiceClient, error::AuthServiceClientError};
use calendar_events::domain::models::CalendarGrantBinding;
use calendar_events::domain::ports::{CalendarProviderError, CalendarProviderErrorKind};
use calendar_events::outbound::icloud::reader::IcloudLogins;
use icloud_calendar::IcloudLogin;
use std::sync::Arc;

/// [`IcloudLogins`] backed by the authentication service.
#[derive(Clone)]
pub struct AuthServiceIcloudLogins(pub Arc<AuthServiceClient>);

impl IcloudLogins for AuthServiceIcloudLogins {
    async fn login(
        &self,
        binding: CalendarGrantBinding,
    ) -> Result<IcloudLogin, CalendarProviderError> {
        let response = self
            .0
            .get_icloud_login(
                binding.link_id,
                binding.grant_generation,
                binding.sync_generation,
            )
            .await
            .map_err(|error| match error {
                // The password was revoked or replaced: only a reconnect helps.
                // A 404 means only that the service cannot serve iCloud now
                // (its key is not configured): retried, never a reconnect.
                AuthServiceClientError::Unauthorized => {
                    CalendarProviderError::new(
                        CalendarProviderErrorKind::ReauthRequired,
                        "the iCloud login is no longer valid",
                    )
                }
                _ => CalendarProviderError::new(
                    CalendarProviderErrorKind::Transient,
                    "the iCloud login could not be read",
                ),
            })?;
        IcloudLogin::new(&response.address, &response.password).map_err(|_| {
            CalendarProviderError::new(
                CalendarProviderErrorKind::ReauthRequired,
                "the stored iCloud login is unusable",
            )
        })
    }
}
