//! In-memory port implementations for tests.

use std::sync::Mutex;

use chrono::{TimeZone, Utc};

use crate::domain::{
    models::{AdminPaypalSubscription, AdminUser, AiUsageReport, AiUsageSummary, Page},
    ports::StaffAdminRepo,
};

pub(crate) const ADMIN_ID: &str = "macro|oncall@quewd.com";
pub(crate) const OUTSIDER_ID: &str = "macro|ada@example.com";

#[derive(Debug, thiserror::Error)]
#[error("fake failure")]
pub(crate) struct FakeError;

/// Holds one row of each kind; `ADMIN_ID` is the only admin.
#[derive(Default)]
pub(crate) struct FakeRepo {
    /// The (query, limit) each `list_users` call received.
    pub(crate) user_calls: Mutex<Vec<(Option<String>, u32)>>,
    /// The (days, limit) each `ai_usage` call received.
    pub(crate) usage_calls: Mutex<Vec<(u32, u32)>>,
}

pub(crate) fn user() -> AdminUser {
    AdminUser {
        id: OUTSIDER_ID.into(),
        email: "ada@example.com".into(),
        name: Some("Ada".into()),
        roles: vec!["self_serve".into()],
        team: None,
        team_role: None,
        quota: Some(
            user_quota::CreateUserQuotaRequest {
                documents: 3,
                ai_chat_messages: 7,
            }
            .into(),
        ),
        created_at: None,
        last_seen_at: None,
        deactivated_at: None,
    }
}

impl StaffAdminRepo for FakeRepo {
    type Err = FakeError;

    async fn has_permission(&self, user_id: &str, permission: &str) -> Result<bool, FakeError> {
        Ok(user_id == ADMIN_ID && permission == "write:admin_panel")
    }

    async fn list_users(
        &self,
        query: Option<&str>,
        limit: u32,
    ) -> Result<Page<AdminUser>, FakeError> {
        self.user_calls
            .lock()
            .unwrap()
            .push((query.map(str::to_owned), limit));
        Ok(Page {
            items: vec![user()],
            total: 1,
        })
    }

    async fn ai_usage(&self, days: u32, limit: u32) -> Result<AiUsageReport, FakeError> {
        self.usage_calls.lock().unwrap().push((days, limit));
        let usage = vec![AiUsageSummary {
            user_id: OUTSIDER_ID.into(),
            email: Some("ada@example.com".into()),
            completions: 2,
            input_tokens: 100,
            output_tokens: 50,
            cost_usd: 0.25,
            unpriced: 1,
            last_used_at: Utc.with_ymd_and_hms(2026, 12, 1, 0, 0, 0).unwrap(),
        }];
        Ok(AiUsageReport {
            usage,
            people: 3,
            cost_usd: 0.75,
            unpriced: 2,
        })
    }

    async fn paypal_subscriptions(
        &self,
        _limit: u32,
    ) -> Result<Page<AdminPaypalSubscription>, FakeError> {
        let at = Utc.with_ymd_and_hms(2026, 12, 1, 0, 0, 0).unwrap();
        let items = vec![AdminPaypalSubscription {
            id: "I-ABC".into(),
            user_id: OUTSIDER_ID.into(),
            email: Some("ada@example.com".into()),
            plan_id: "P-XYZ".into(),
            plan_name: None,
            status: "ACTIVE".into(),
            quantity: 1,
            for_team: false,
            team: None,
            next_billing_time: Some(at),
            access_until: None,
            created_at: at,
            updated_at: at,
        }];
        Ok(Page { items, total: 1 })
    }
}
