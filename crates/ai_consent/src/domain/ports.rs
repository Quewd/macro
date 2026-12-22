//! Ports (trait contracts) for the AI consent domain.

use quewd_user_id::user_id::QuewdUserIdStr;

use crate::domain::models::{AiConsent, AiConsentError};

/// Outbound persistence port.
pub trait AiConsentRepo: Send + Sync + 'static {
    /// The error type returned by repository operations.
    type Err: std::error::Error + Send + Sync + 'static;

    /// The user's agreement. `None` means the user does not exist; a default
    /// [`AiConsent`] means they never agreed.
    fn get(
        &self,
        user_id: &QuewdUserIdStr<'_>,
    ) -> impl Future<Output = Result<Option<AiConsent>, Self::Err>> + Send;

    /// Record that the user agreed to `version` now, replacing any earlier
    /// agreement. Returns the stored agreement, or `None` when the user does
    /// not exist.
    fn agree(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        version: i32,
    ) -> impl Future<Output = Result<Option<AiConsent>, Self::Err>> + Send;
}

/// Inbound service port, used by drivers (HTTP).
pub trait AiConsentService: Send + Sync + 'static {
    /// The user's agreement; empty when they never agreed.
    fn get(
        &self,
        user_id: &QuewdUserIdStr<'_>,
    ) -> impl Future<Output = Result<AiConsent, AiConsentError>> + Send;

    /// Record that the user agreed to notice `version`.
    fn agree(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        version: i32,
    ) -> impl Future<Output = Result<AiConsent, AiConsentError>> + Send;
}
