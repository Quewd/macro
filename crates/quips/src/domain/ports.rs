//! The repository port.

use std::future::Future;

use uuid::Uuid;

use super::models::{
    Discover, FeedTopicState, Notification, NotificationKind, PersonCard, Profile, ProfileUpdate,
    Quip, QuipFilter, QuipsError, RateKind, ReportEntry, ReportNotice, SourceRequest, SourceTopic,
    StoredFile,
};

/// A quip ready to store: text already cleaned, tags and mentions already read.
#[derive(Debug, Clone)]
pub struct StoredQuip {
    /// UUIDv7.
    pub id: Uuid,
    /// Writer.
    pub author: Uuid,
    /// Answers this quip.
    pub parent: Option<Uuid>,
    /// Quotes this quip.
    pub quote: Option<Uuid>,
    /// Clean text.
    pub body: String,
    /// Pictures or video.
    pub media: Vec<super::models::Media>,
    /// Lower-case hashtags, no `#`.
    pub tags: Vec<String>,
    /// Handles written as `@handle`, lower-case.
    pub mentions: Vec<String>,
}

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

    /// Visible quips matching `filter`, at most `limit`, as `viewer` sees
    /// them (blocked and muted people left out of lists). Newest first
    /// (replies oldest first), older than `before`.
    fn quips(
        &self,
        viewer: Uuid,
        filter: QuipFilter,
        before: Option<Uuid>,
        limit: i64,
    ) -> impl Future<Output = Result<Vec<Quip>, QuipsError>> + Send;

    /// Store a new quip with its media, tags and mentions. Returns the
    /// profile ids that were mentioned and may be told.
    fn insert_quip(
        &self,
        quip: &StoredQuip,
    ) -> impl Future<Output = Result<Vec<Uuid>, QuipsError>> + Send;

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

    /// Repost or take the repost back; repeating is harmless.
    fn set_repost(
        &self,
        viewer: Uuid,
        quip: Uuid,
        reposted: bool,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// Follow or unfollow; repeating is harmless.
    fn set_follow(
        &self,
        follower: Uuid,
        followed: Uuid,
        following: bool,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// Mute or unmute; repeating is harmless.
    fn set_mute(
        &self,
        viewer: Uuid,
        other: Uuid,
        muted: bool,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// Block or unblock; blocking also ends follows both ways.
    fn set_block(
        &self,
        viewer: Uuid,
        other: Uuid,
        blocked: bool,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// Whether either of the two blocked the other.
    fn blocked_between(
        &self,
        a: Uuid,
        b: Uuid,
    ) -> impl Future<Output = Result<bool, QuipsError>> + Send;

    /// How many of `kind` this person did in the last `seconds`.
    fn recent_actions(
        &self,
        who: Uuid,
        kind: RateKind,
        seconds: i64,
    ) -> impl Future<Output = Result<i64, QuipsError>> + Send;

    /// Whether this is the official account.
    fn is_official(&self, who: Uuid) -> impl Future<Output = Result<bool, QuipsError>> + Send;

    /// The newest reports.
    fn reports(
        &self,
        limit: i64,
    ) -> impl Future<Output = Result<Vec<ReportEntry>, QuipsError>> + Send;

    /// Record a report; repeating is harmless.
    fn report(
        &self,
        viewer: Uuid,
        quip: Uuid,
        reason: &str,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// Tell `recipient` something happened. Does nothing when the recipient
    /// is the actor or blocked them.
    fn notify(
        &self,
        recipient: Uuid,
        actor: Uuid,
        kind: NotificationKind,
        quip: Option<Uuid>,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// The viewer's notifications, newest first, older than `before`.
    fn notifications(
        &self,
        viewer: Uuid,
        before: Option<Uuid>,
        limit: i64,
    ) -> impl Future<Output = Result<Vec<Notification>, QuipsError>> + Send;

    /// How many notifications the viewer has not seen.
    fn unread_count(&self, viewer: Uuid) -> impl Future<Output = Result<i64, QuipsError>> + Send;

    /// Mark everything the viewer has as seen.
    fn mark_read(&self, viewer: Uuid) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// People whose handle or name starts with, or contains, `query`.
    fn search_people(
        &self,
        viewer: Uuid,
        query: &str,
        limit: i64,
    ) -> impl Future<Output = Result<Vec<PersonCard>, QuipsError>> + Send;

    /// Tags in use lately and people worth following.
    fn discover(&self, viewer: Uuid) -> impl Future<Output = Result<Discover, QuipsError>> + Send;

    /// The first time only: follow the source feeds of every topic the
    /// viewer has on. Never again, so an unfollow holds.
    fn onboard_sources(&self, viewer: Uuid)
    -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// The Feeds list as the viewer has it.
    fn source_topics(
        &self,
        viewer: Uuid,
    ) -> impl Future<Output = Result<Vec<FeedTopicState>, QuipsError>> + Send;

    /// Turn a topic on (follow its source feeds) or off (unfollow them).
    fn set_source_topic(
        &self,
        viewer: Uuid,
        topic: SourceTopic,
        enabled: bool,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// Store a request to claim or remove a source feed.
    fn source_request(
        &self,
        viewer: Uuid,
        source: Uuid,
        request: &SourceRequest,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;
}

/// The app's direct messages and file store.
pub trait DirectMessages: Send + Sync + 'static {
    /// What the file store says about a file; `None` when it has no such file.
    fn file(&self, id: &str)
    -> impl Future<Output = Result<Option<StoredFile>, QuipsError>> + Send;

    /// The channel between two accounts, made when they have none.
    fn open(&self, from: &str, to: &str)
    -> impl Future<Output = Result<String, QuipsError>> + Send;

    /// Called once after a report is stored, to tell the moderators. It never
    /// fails the report: an adapter that cannot deliver logs and returns.
    fn report_filed(&self, _notice: &ReportNotice) -> impl Future<Output = ()> + Send {
        async {}
    }
}
