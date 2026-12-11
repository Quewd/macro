//! Domain models for the staff admin overview.

use chrono::{DateTime, Utc};
use serde::Serialize;
use user_quota::UserQuota;

/// The permission that opens the admin overview.
pub const ADMIN_PERMISSION: &str = "write:admin_panel";

/// The permission that lifts the free quota.
pub const PROFESSIONAL_PERMISSION: &str = "read:professional_features";

/// Most rows any list returns.
pub const MAX_LIMIT: u32 = 200;

/// Rows a list returns when the caller names no limit.
pub const DEFAULT_LIMIT: u32 = 50;

/// Longest window, in days, the AI usage summary covers.
pub const MAX_USAGE_DAYS: u32 = 365;

/// Errors returned by the staff admin service.
#[derive(Debug, thiserror::Error)]
pub enum StaffAdminError {
    /// The caller does not have the admin permission.
    #[error("only Quewd staff can open the admin overview")]
    Forbidden,
    /// An internal error occurred.
    #[error("internal error")]
    Internal(rootcause::Report),
}

impl From<rootcause::Report> for StaffAdminError {
    fn from(report: rootcause::Report) -> Self {
        Self::Internal(report)
    }
}

/// Clamps a requested row count to `1..=MAX_LIMIT`, defaulting when absent.
pub fn clamp_limit(limit: Option<u32>) -> u32 {
    limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT)
}

/// Clamps a requested usage window to `1..=MAX_USAGE_DAYS`, defaulting to 30.
pub fn clamp_days(days: Option<u32>) -> u32 {
    days.unwrap_or(30).clamp(1, MAX_USAGE_DAYS)
}

/// Normalises a search term: trimmed, `None` when empty.
pub fn normalize_query(query: Option<&str>) -> Option<String> {
    query
        .map(str::trim)
        .filter(|q| !q.is_empty())
        .map(str::to_owned)
}

/// One person, as the admin users list shows them.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct AdminUser {
    /// User id, e.g. `macro|ada@example.com`.
    pub id: String,
    /// Sign-in email.
    pub email: String,
    /// Display name, when set.
    pub name: Option<String>,
    /// Role ids held.
    pub roles: Vec<String>,
    /// Team name, when on a team.
    pub team: Option<String>,
    /// Role on that team.
    pub team_role: Option<String>,
    /// Free-plan quota usage; `None` when the quota is lifted (professional).
    pub quota: Option<UserQuota>,
    /// When the account was created.
    pub created_at: Option<DateTime<Utc>>,
    /// When a signed-in client was last connected.
    pub last_seen_at: Option<DateTime<Utc>>,
    /// When the account was deactivated, if it was.
    pub deactivated_at: Option<DateTime<Utc>>,
}

/// AI usage and cost for one person over a window.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct AiUsageSummary {
    /// User id.
    pub user_id: String,
    /// Sign-in email, when the user still exists.
    pub email: Option<String>,
    /// Completions recorded.
    pub completions: i64,
    /// Input tokens.
    pub input_tokens: i64,
    /// Output tokens.
    pub output_tokens: i64,
    /// Cost in US dollars.
    pub cost_usd: f64,
    /// Most recent completion.
    pub last_used_at: DateTime<Utc>,
}

/// One PayPal subscription.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct AdminPaypalSubscription {
    /// PayPal subscription id (`I-...`).
    pub id: String,
    /// Subscriber's user id.
    pub user_id: String,
    /// Subscriber's email.
    pub email: Option<String>,
    /// PayPal plan id (`P-...`).
    pub plan_id: String,
    /// PayPal status, e.g. `ACTIVE`.
    pub status: String,
    /// Seats.
    pub quantity: i32,
    /// Whether it pays for a team.
    pub for_team: bool,
    /// Team it pays for.
    pub team: Option<String>,
    /// Next charge.
    pub next_billing_time: Option<DateTime<Utc>>,
    /// Access end for a cancelled subscription.
    pub access_until: Option<DateTime<Utc>>,
    /// Created.
    pub created_at: DateTime<Utc>,
    /// Last changed.
    pub updated_at: DateTime<Utc>,
}
