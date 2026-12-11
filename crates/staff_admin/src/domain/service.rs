//! Staff admin service implementation.

#[cfg(test)]
mod test;

use std::collections::HashMap;

use crate::domain::{
    models::{
        ADMIN_PERMISSION, AdminPaypalSubscription, AdminUser, AiUsageReport, Page, StaffAdminError,
        clamp_days, clamp_limit, normalize_query,
    },
    ports::{StaffAdminRepo, StaffAdminService},
};

/// The concrete staff admin service.
pub struct StaffAdminServiceImpl<R> {
    repo: R,
    /// Display name per PayPal plan id, from the billing config.
    plan_names: HashMap<String, String>,
}

impl<R> StaffAdminServiceImpl<R> {
    /// Create a service over the given storage.
    pub fn new(repo: R) -> Self {
        Self {
            repo,
            plan_names: HashMap::new(),
        }
    }

    /// Name PayPal plans by id (e.g. `P-…` to "Premium monthly"). Ids not
    /// listed keep no name, and the screen shows the raw id.
    #[must_use]
    pub fn with_plan_names(mut self, plan_names: impl IntoIterator<Item = (String, String)>) -> Self {
        self.plan_names = plan_names.into_iter().collect();
        self
    }
}

fn internal<E: std::error::Error + Send + Sync + 'static>(e: E) -> StaffAdminError {
    rootcause::Report::new(e).into_dynamic().into()
}

impl<R: StaffAdminRepo> StaffAdminServiceImpl<R> {
    async fn require_admin(&self, caller: &str) -> Result<(), StaffAdminError> {
        if self
            .repo
            .has_permission(caller, ADMIN_PERMISSION)
            .await
            .map_err(internal)?
        {
            Ok(())
        } else {
            Err(StaffAdminError::Forbidden)
        }
    }
}

impl<R: StaffAdminRepo> StaffAdminService for StaffAdminServiceImpl<R> {
    #[tracing::instrument(skip_all, fields(limit = ?limit), err)]
    async fn list_users(
        &self,
        caller: &str,
        query: Option<&str>,
        limit: Option<u32>,
    ) -> Result<Page<AdminUser>, StaffAdminError> {
        self.require_admin(caller).await?;
        let query = normalize_query(query);
        self.repo
            .list_users(query.as_deref(), clamp_limit(limit))
            .await
            .map_err(internal)
    }

    #[tracing::instrument(skip_all, fields(days = ?days, limit = ?limit), err)]
    async fn ai_usage(
        &self,
        caller: &str,
        days: Option<u32>,
        limit: Option<u32>,
    ) -> Result<AiUsageReport, StaffAdminError> {
        self.require_admin(caller).await?;
        self.repo
            .ai_usage(clamp_days(days), clamp_limit(limit))
            .await
            .map_err(internal)
    }

    #[tracing::instrument(skip_all, fields(limit = ?limit), err)]
    async fn paypal_subscriptions(
        &self,
        caller: &str,
        limit: Option<u32>,
    ) -> Result<Page<AdminPaypalSubscription>, StaffAdminError> {
        self.require_admin(caller).await?;
        let mut page = self
            .repo
            .paypal_subscriptions(clamp_limit(limit))
            .await
            .map_err(internal)?;
        for sub in &mut page.items {
            sub.plan_name = self.plan_names.get(&sub.plan_id).cloned();
        }
        Ok(page)
    }
}
