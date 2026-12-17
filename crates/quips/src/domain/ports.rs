//! The repository port.

use std::future::Future;

use uuid::Uuid;

use super::models::{Profile, ProfileUpdate, Quip, QuipFilter, QuipsError};

/// Storage for quips. `viewer` is always the caller's profile id.
pub trait QuipsRepo: Send + Sync + 'static {
    /// The profile id of an account, creating the profile when it has none.
    /// [`QuipsError::NotFound`] when there is no such account.
    fn ensure_profile(
        &self,
        user_id: &str,
    ) -> impl Future<Output = Result<Uuid, QuipsError>> + Send;

    /// Whether two accounts are in a team or a conversation together.
    fn shares_space(
        &self,
        user_id: &str,
        other_id: &str,
    ) -> impl Future<Output = Result<bool, QuipsError>> + Send;

    /// The profile id that has `handle`.
    fn profile_by_handle(
        &self,
        handle: &str,
    ) -> impl Future<Output = Result<Option<Uuid>, QuipsError>> + Send;

    /// A profile as `viewer` sees it.
    fn profile(
        &self,
        viewer: Uuid,
        id: Uuid,
    ) -> impl Future<Output = Result<Option<Profile>, QuipsError>> + Send;

    /// Change a profile. [`QuipsError::HandleTaken`] on a clash.
    fn update_profile(
        &self,
        id: Uuid,
        update: &ProfileUpdate,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// Visible quips matching `filter`, at most `limit`. Newest first (replies
    /// oldest first), older than `before`.
    fn quips(
        &self,
        viewer: Uuid,
        filter: QuipFilter,
        before: Option<Uuid>,
        limit: i64,
    ) -> impl Future<Output = Result<Vec<Quip>, QuipsError>> + Send;

    /// Store a new quip.
    fn insert_quip(
        &self,
        id: Uuid,
        author: Uuid,
        parent: Option<Uuid>,
        body: &str,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// Hide `author`'s quip. False when it is not theirs or already gone.
    fn delete_quip(
        &self,
        author: Uuid,
        id: Uuid,
    ) -> impl Future<Output = Result<bool, QuipsError>> + Send;

    /// Like or unlike; repeating is harmless.
    fn set_like(
        &self,
        viewer: Uuid,
        quip: Uuid,
        liked: bool,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// Follow or unfollow; repeating is harmless.
    fn set_follow(
        &self,
        follower: Uuid,
        followed: Uuid,
        following: bool,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;
}

/// The app's direct messages.
pub trait DirectMessages: Send + Sync + 'static {
    /// The channel between two accounts, made when they have none.
    fn open(&self, from: &str, to: &str)
    -> impl Future<Output = Result<String, QuipsError>> + Send;
}
