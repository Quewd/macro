//! Port definitions for the staff admin domain.

use std::future::Future;

use crate::domain::models::{
    AdminPaypalSubscription, AdminUser, AiUsageReport, Page, StaffAdminError,
};

/// Read access to the tables the overview shows.
pub trait StaffAdminRepo: Send + Sync + 'static {
    /// The error type returned by repository operations.
    type Err: std::error::Error + Send + Sync + 'static;

    /// Whether `user_id` holds `permission` through any role.
    fn has_permission(
        &self,
        user_id: &str,
        permission: &str,
    ) -> impl Future<Output = Result<bool, Self::Err>> + Send;

    /// Up to `limit` people, newest first, whose email or name contains `query`.
    fn list_users(
        &self,
        query: Option<&str>,
        limit: u32,
    ) -> impl Future<Output = Result<Page<AdminUser>, Self::Err>> + Send;

    /// AI usage per person over the last `days`, costliest first, with totals
    /// across everyone.
    fn ai_usage(
        &self,
        days: u32,
        limit: u32,
    ) -> impl Future<Output = Result<AiUsageReport, Self::Err>> + Send;

    /// Up to `limit` PayPal subscriptions, newest first.
    fn paypal_subscriptions(
        &self,
        limit: u32,
    ) -> impl Future<Output = Result<Page<AdminPaypalSubscription>, Self::Err>> + Send;
}

/// The staff admin service. Every call refuses callers without the admin permission.
pub trait StaffAdminService: Send + Sync + 'static {
    /// People, optionally filtered by `query`.
    fn list_users(
        &self,
        caller: &str,
        query: Option<&str>,
        limit: Option<u32>,
    ) -> impl Future<Output = Result<Page<AdminUser>, StaffAdminError>> + Send;

    /// AI usage and cost per person.
    fn ai_usage(
        &self,
        caller: &str,
        days: Option<u32>,
        limit: Option<u32>,
    ) -> impl Future<Output = Result<AiUsageReport, StaffAdminError>> + Send;

    /// PayPal subscriptions.
    fn paypal_subscriptions(
        &self,
        caller: &str,
        limit: Option<u32>,
    ) -> impl Future<Output = Result<Page<AdminPaypalSubscription>, StaffAdminError>> + Send;
}
