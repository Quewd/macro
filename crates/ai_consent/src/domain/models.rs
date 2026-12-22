//! Domain models for AI consent.

use chrono::{DateTime, Utc};

/// What an account agreed to: the notice version and when. Both are `None`
/// when the account never agreed.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
#[cfg_attr(
    feature = "inbound",
    derive(serde::Serialize, serde::Deserialize, utoipa::ToSchema),
    serde(rename_all = "camelCase")
)]
pub struct AiConsent {
    /// The notice version agreed to.
    pub version: Option<i32>,
    /// When the account agreed.
    pub accepted_at: Option<DateTime<Utc>>,
}

/// The agreement a client records: the notice version the person saw.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[cfg_attr(
    feature = "inbound",
    derive(serde::Serialize, serde::Deserialize, utoipa::ToSchema)
)]
pub struct AiConsentAgreement {
    /// The notice version shown when the person agreed.
    pub version: i32,
}

/// Errors returned by the AI consent service.
#[derive(Debug, thiserror::Error)]
pub enum AiConsentError {
    /// The user does not exist.
    #[error("user not found")]
    UserNotFound,
    /// The version is not a notice version (it must be positive).
    #[error("invalid notice version")]
    InvalidVersion,
    /// Any other internal error.
    #[error("internal AI consent error: {0:?}")]
    Internal(rootcause::Report),
}

impl From<rootcause::Report> for AiConsentError {
    fn from(report: rootcause::Report) -> Self {
        AiConsentError::Internal(report)
    }
}
