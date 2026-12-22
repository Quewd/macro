//! AI consent service implementation.

#[cfg(test)]
mod test;

use quewd_user_id::user_id::QuewdUserIdStr;

use crate::domain::models::{AiConsent, AiConsentError};
use crate::domain::ports::{AiConsentRepo, AiConsentService};

/// Concrete service backed by an [AiConsentRepo].
#[derive(Debug, Clone)]
pub struct AiConsentServiceImpl<R> {
    repo: R,
}

impl<R: AiConsentRepo> AiConsentServiceImpl<R> {
    /// Create a service backed by the provided repository.
    pub fn new(repo: R) -> Self {
        Self { repo }
    }
}

impl<R: AiConsentRepo> AiConsentService for AiConsentServiceImpl<R> {
    #[tracing::instrument(err, skip_all)]
    async fn get(&self, user_id: &QuewdUserIdStr<'_>) -> Result<AiConsent, AiConsentError> {
        self.repo
            .get(user_id)
            .await
            .map_err(|e| rootcause::Report::new(e).into_dynamic())?
            .ok_or(AiConsentError::UserNotFound)
    }

    #[tracing::instrument(err, skip_all, fields(version))]
    async fn agree(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        version: i32,
    ) -> Result<AiConsent, AiConsentError> {
        if version < 1 {
            return Err(AiConsentError::InvalidVersion);
        }
        self.repo
            .agree(user_id, version)
            .await
            .map_err(|e| rootcause::Report::new(e).into_dynamic())?
            .ok_or(AiConsentError::UserNotFound)
    }
}
