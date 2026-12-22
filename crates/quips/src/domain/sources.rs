//! Source feeds: bringing in the public posts of well-known accounts from
//! other sites, once each, and taking them down when the original goes.
//!
//! A round takes the sources that are due, reads each on its own (one that
//! fails is retried later with a growing wait and never holds up the rest),
//! stores the posts that are new, and checks a few older posts are still up.

use std::{future::Future, time::Duration};

use chrono::{DateTime, Utc};
use uuid::Uuid;

use super::{
    models::QuipsError,
    service::{EMPTY_BODY, MAX_BODY, clean_text},
};

/// A source feed due to be read.
#[derive(Debug, Clone)]
pub struct DueSource {
    /// Its profile.
    pub profile_id: Uuid,
    /// `x`, `youtube`, `bluesky` or `rss`.
    pub platform: String,
    /// What to read: a channel id, a handle or a feed address.
    pub feed_ref: String,
    /// Failures in a row so far.
    pub fail_count: i32,
}

/// One post read from a source.
#[derive(Debug, Clone, PartialEq)]
pub struct FetchedPost {
    /// The post's id on its site; unique per source.
    pub external_id: String,
    /// The original post.
    pub url: String,
    /// The post's own text (Bluesky), else none.
    pub text: Option<String>,
    /// A video's or an article's title.
    pub title: Option<String>,
    /// A preview picture on the original site.
    pub preview_image_url: Option<String>,
    /// When it was posted.
    pub published_at: DateTime<Utc>,
    /// The site's own numbers, when it gives them.
    pub likes: Option<i64>,
    /// Replies on the site.
    pub replies: Option<i64>,
    /// Views on the site.
    pub views: Option<i64>,
}

/// A stored post to check is still up.
#[derive(Debug, Clone)]
pub struct StoredPost {
    /// Its quip.
    pub quip_id: Uuid,
    /// Its source's platform.
    pub platform: String,
    /// Its id on the site.
    pub external_id: String,
    /// The original post.
    pub url: String,
}

/// Whether an original post still exists.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Presence {
    /// It is still up.
    Present,
    /// It was deleted or made private.
    Gone,
    /// The site did not say (an error, a limit): ask again later.
    Unknown,
}

/// Why a source could not be read.
#[derive(Debug, thiserror::Error)]
pub enum FetchError {
    /// This platform is not set up (the paid X API).
    #[error("{0} is not set up")]
    NotConfigured(&'static str),
    /// The site answered with an error or something unreadable.
    #[error("{0}")]
    Failed(String),
}

/// Reads the sites.
pub trait SourceClient: Send + Sync + 'static {
    /// The newest posts of a source, newest first or in any order.
    fn fetch(
        &self,
        source: &DueSource,
    ) -> impl Future<Output = Result<Vec<FetchedPost>, FetchError>> + Send;

    /// Whether a stored post's original is still up.
    fn presence(&self, post: &StoredPost) -> impl Future<Output = Presence> + Send;
}

/// What the feeder stores.
pub trait SourceStore: Send + Sync + 'static {
    /// Claim up to `limit` due sources for `lease`, so two servers never read
    /// the same one at once.
    fn claim_due(
        &self,
        limit: i64,
        lease: Duration,
    ) -> impl Future<Output = Result<Vec<DueSource>, QuipsError>> + Send;

    /// Which of these ids the source already has.
    fn known(
        &self,
        source: Uuid,
        external_ids: &[String],
    ) -> impl Future<Output = Result<Vec<String>, QuipsError>> + Send;

    /// Store one new post as a quip. False when it was already there (a race
    /// with another server): nothing is stored twice.
    fn insert_post(
        &self,
        source: Uuid,
        quip_id: Uuid,
        body: &str,
        post: &FetchedPost,
    ) -> impl Future<Output = Result<bool, QuipsError>> + Send;

    /// Posts seen again in the source: still up, with fresh numbers.
    fn refresh_posts(
        &self,
        source: Uuid,
        posts: &[FetchedPost],
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// The source was read; read it again after `next`.
    fn fetched(
        &self,
        source: Uuid,
        next: Duration,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// The source failed; try again after `next`.
    fn failed(
        &self,
        source: Uuid,
        error: &str,
        next: Duration,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;

    /// Recent posts not checked for a while, oldest check first.
    fn posts_to_check(
        &self,
        limit: i64,
    ) -> impl Future<Output = Result<Vec<StoredPost>, QuipsError>> + Send;

    /// Record a check: still up, or gone (the quip is taken down).
    fn checked(
        &self,
        quip_id: Uuid,
        presence: Presence,
    ) -> impl Future<Output = Result<(), QuipsError>> + Send;
}

/// Sources read in one round.
pub const SOURCES_PER_ROUND: i64 = 6;
/// Older posts checked in one round.
pub const CHECKS_PER_ROUND: i64 = 12;
/// New posts taken from one source in one read, newest first.
pub const NEW_PER_READ: usize = 5;
/// Posts older than this are not brought in.
pub const MAX_AGE_DAYS: i64 = 14;
const LEASE: Duration = Duration::from_secs(10 * 60);

/// How long until a source is read again after a good read.
pub fn interval(platform: &str) -> Duration {
    match platform {
        "bluesky" => Duration::from_secs(15 * 60),
        _ => Duration::from_secs(30 * 60),
    }
}

/// How long until a failed source is tried again: 15 minutes, doubling with
/// each failure in a row, at most a day.
pub fn backoff(fail_count: i32) -> Duration {
    let minutes = 15u64.saturating_mul(1u64 << fail_count.clamp(0, 10));
    Duration::from_secs(minutes.min(24 * 60) * 60)
}

/// The quip text for a post: its own text, else its title, cleaned and cut
/// to fit a quip.
pub fn body_for(post: &FetchedPost) -> String {
    let raw = post
        .text
        .as_deref()
        .filter(|t| !t.trim().is_empty())
        .or(post.title.as_deref())
        .unwrap_or_default();
    let clean = clean_text(raw);
    if clean.trim().is_empty() {
        return EMPTY_BODY.to_string();
    }
    if clean.chars().count() <= MAX_BODY {
        return clean;
    }
    let mut cut: String = clean.chars().take(MAX_BODY - 1).collect();
    cut = cut.trim_end().to_string();
    cut.push('…');
    cut
}

/// A UUIDv7 at the time the original was posted, so source quips sort by it.
/// A time in the future counts as now.
pub fn quip_id_at(published_at: DateTime<Utc>, now: DateTime<Utc>) -> Uuid {
    let at = published_at.min(now);
    let ts = uuid::Timestamp::from_unix(
        uuid::NoContext,
        at.timestamp().max(0) as u64,
        at.timestamp_subsec_nanos(),
    );
    Uuid::new_v7(ts)
}

/// The posts worth bringing in: not too old, not already known, newest
/// first, at most [`NEW_PER_READ`].
pub fn pick_new(
    mut posts: Vec<FetchedPost>,
    known: &[String],
    now: DateTime<Utc>,
) -> Vec<FetchedPost> {
    let oldest = now - chrono::Duration::days(MAX_AGE_DAYS);
    posts.retain(|p| p.published_at >= oldest && !known.contains(&p.external_id));
    posts.sort_by(|a, b| b.published_at.cmp(&a.published_at));
    posts.dedup_by(|a, b| a.external_id == b.external_id);
    posts.truncate(NEW_PER_READ);
    posts
}

/// Brings source posts in.
pub struct SourceFeeder<S, C> {
    store: S,
    client: C,
}

/// What one round did.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct RoundReport {
    /// Sources read without error.
    pub read: usize,
    /// Sources that failed.
    pub failed: usize,
    /// New quips stored.
    pub added: usize,
    /// Quips taken down because the original is gone.
    pub removed: usize,
}

impl<S: SourceStore, C: SourceClient> SourceFeeder<S, C> {
    /// Build the feeder.
    pub fn new(store: S, client: C) -> Self {
        Self { store, client }
    }

    /// Read the due sources, then check some older posts.
    pub async fn round(&self) -> Result<RoundReport, QuipsError> {
        let mut report = RoundReport::default();
        let due = self.store.claim_due(SOURCES_PER_ROUND, LEASE).await?;
        for source in &due {
            match self.read_one(source).await {
                Ok(added) => {
                    report.read += 1;
                    report.added += added;
                }
                Err(error) => {
                    report.failed += 1;
                    tracing::warn!(source = %source.profile_id, platform = %source.platform, error = %error, "source feed read failed");
                    let next = match error {
                        // Not set up: look again in a day, without counting it as a failure streak.
                        FetchError::NotConfigured(_) => Duration::from_secs(24 * 60 * 60),
                        FetchError::Failed(_) => backoff(source.fail_count),
                    };
                    let text: String = error.to_string().chars().take(300).collect();
                    self.store.failed(source.profile_id, &text, next).await?;
                }
            }
        }
        for post in self.store.posts_to_check(CHECKS_PER_ROUND).await? {
            let presence = self.client.presence(&post).await;
            if presence == Presence::Gone {
                report.removed += 1;
                tracing::info!(quip = %post.quip_id, "source post gone; taken down");
            }
            self.store.checked(post.quip_id, presence).await?;
        }
        Ok(report)
    }

    async fn read_one(&self, source: &DueSource) -> Result<usize, FetchError> {
        let posts = self.client.fetch(source).await?;
        let store_error = |e: QuipsError| FetchError::Failed(format!("store: {e}"));
        let ids: Vec<String> = posts.iter().map(|p| p.external_id.clone()).collect();
        let known = self
            .store
            .known(source.profile_id, &ids)
            .await
            .map_err(store_error)?;
        let seen: Vec<FetchedPost> = posts
            .iter()
            .filter(|p| known.contains(&p.external_id))
            .cloned()
            .collect();
        self.store
            .refresh_posts(source.profile_id, &seen)
            .await
            .map_err(store_error)?;
        let now = Utc::now();
        let mut added = 0;
        for post in pick_new(posts, &known, now) {
            let body = body_for(&post);
            if super::moderation::is_blocked(&body) {
                continue;
            }
            let id = quip_id_at(post.published_at, now);
            if self
                .store
                .insert_post(source.profile_id, id, &body, &post)
                .await
                .map_err(store_error)?
            {
                added += 1;
            }
        }
        self.store
            .fetched(source.profile_id, interval(&source.platform))
            .await
            .map_err(store_error)?;
        Ok(added)
    }
}

#[cfg(test)]
mod test;
