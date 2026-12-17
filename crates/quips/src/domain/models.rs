//! Quips domain models.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Who wrote a quip, as the feed shows them. Carries no account id: the feed
/// is read by the whole community and account ids hold email addresses.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct QuipAuthor {
    /// Profile id.
    pub profile_id: Uuid,
    /// Unique handle, without the `@`.
    pub handle: String,
    /// The account's name, or the handle when it has none.
    pub name: String,
    /// The account's picture.
    pub avatar_url: Option<String>,
}

/// One post or reply.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct Quip {
    /// UUIDv7, so ids sort by creation time.
    pub id: Uuid,
    /// The quip this answers.
    pub parent_id: Option<Uuid>,
    /// Plain text.
    pub body: String,
    /// When it was posted.
    pub created_at: DateTime<Utc>,
    /// The writer.
    pub author: QuipAuthor,
    /// People who like it.
    pub like_count: i64,
    /// Replies still visible.
    pub reply_count: i64,
    /// Whether the viewer likes it.
    pub liked_by_me: bool,
    /// Whether the viewer wrote it.
    pub is_mine: bool,
}

/// A page of quips, newest first.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct QuipPage {
    /// The quips.
    pub quips: Vec<Quip>,
    /// Pass as `before` for the next page; absent on the last.
    pub next_cursor: Option<Uuid>,
}

/// A quip with the conversation around it.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct QuipThread {
    /// The quip it answers, when that one is still visible.
    pub parent: Option<Quip>,
    /// The quip asked for.
    pub quip: Quip,
    /// Its replies, oldest first.
    pub replies: Vec<Quip>,
    /// Pass as `after` for the replies that follow.
    pub next_cursor: Option<Uuid>,
}

/// The conversation with someone.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct Conversation {
    /// Direct message channel id.
    pub channel_id: String,
}

/// A person's profile: the one profile of their account.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    /// Profile id.
    pub id: Uuid,
    /// The account. It holds an email address, so it is never part of a
    /// profile read.
    #[serde(skip)]
    pub user_id: String,
    /// Unique handle, without the `@`.
    pub handle: String,
    /// The account's name, or the handle when it has none.
    pub name: String,
    /// The account's picture.
    pub avatar_url: Option<String>,
    /// A short line about them.
    pub bio: String,
    /// When the profile was made.
    pub joined_at: DateTime<Utc>,
    /// People who follow them.
    pub follower_count: i64,
    /// People they follow.
    pub following_count: i64,
    /// Whether the viewer follows them.
    pub followed_by_me: bool,
    /// Whether this is the viewer's own profile.
    pub is_me: bool,
}

/// Which quips the feed shows.
#[derive(Debug, Clone, Copy, Default, Deserialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub enum FeedTab {
    /// Everyone's.
    #[default]
    Latest,
    /// The viewer's and those of people they follow.
    Following,
}

/// What a list of quips selects.
#[derive(Debug, Clone, Copy)]
pub enum QuipFilter {
    /// The feed: top-level quips.
    Feed(FeedTab),
    /// Everything one person wrote, replies included.
    Author(Uuid),
    /// The replies to a quip, oldest first.
    Replies(Uuid),
    /// One quip.
    One(Uuid),
}

/// Changes to the viewer's own profile; an absent field stays.
#[derive(Debug, Clone, Default, Deserialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct ProfileUpdate {
    /// New handle.
    pub handle: Option<String>,
    /// New bio.
    pub bio: Option<String>,
}

/// Why a request was refused.
#[derive(Debug, thiserror::Error)]
pub enum QuipsError {
    /// No such quip or person, or it was deleted.
    #[error("not found")]
    NotFound,
    /// The input breaks a rule, said in words.
    #[error("{0}")]
    Invalid(&'static str),
    /// Someone else has the handle.
    #[error("that handle is taken")]
    HandleTaken,
    /// The store failed.
    #[error("quips are unavailable")]
    Internal(#[source] Box<dyn std::error::Error + Send + Sync>),
}
