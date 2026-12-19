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
    /// A picture chosen on the profile, a static file id; wins over `avatar_url`.
    pub avatar_file_id: Option<String>,
    /// The official Quewd account.
    pub official: bool,
}

/// A picture or a video on a quip: a file in the static file service.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct Media {
    /// `image` or `video`.
    pub kind: MediaKind,
    /// Static file id.
    pub file_id: String,
}

/// What a [`Media`] is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub enum MediaKind {
    /// A picture.
    Image,
    /// A short video.
    Video,
}

impl MediaKind {
    /// The stored name.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Image => "image",
            Self::Video => "video",
        }
    }
}

/// The quip another quip quotes.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct QuotedQuip {
    /// The quoted quip.
    pub id: Uuid,
    /// Its text.
    pub body: String,
    /// When it was posted.
    pub created_at: DateTime<Utc>,
    /// Its writer.
    pub author: QuipAuthor,
    /// Its pictures or video.
    pub media: Vec<Media>,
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
    /// Reposts and quotes of it.
    pub repost_count: i64,
    /// Whether the viewer reposted it.
    pub reposted_by_me: bool,
    /// Its pictures or video.
    pub media: Vec<Media>,
    /// The quip it quotes, when it is a quote.
    pub quote: Option<QuotedQuip>,
    /// Who reposted it into this list, when it shows up as a repost.
    pub reposted_by: Option<QuipAuthor>,
    /// Pinned to the top of the feed.
    pub pinned: bool,
    /// Position in a list: the id, or the repost's id for a repost. Pass the
    /// last one as `before`.
    pub cursor: Uuid,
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
    /// Quips they wrote (replies excluded).
    pub quip_count: i64,
    /// The official Quewd account.
    pub official: bool,
    /// A name chosen on the profile (the shown name when set).
    pub display_name: Option<String>,
    /// A picture chosen on the profile, a static file id.
    pub avatar_file_id: Option<String>,
    /// Whether the viewer muted them.
    pub muted_by_me: bool,
    /// Whether the viewer blocked them.
    pub blocked_by_me: bool,
    /// Whether they blocked the viewer; such a profile reads as not found.
    #[serde(skip)]
    pub blocked_me: bool,
}

/// A person in a list: search results, who to follow.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct PersonCard {
    /// Who they are.
    pub author: QuipAuthor,
    /// A short line about them.
    pub bio: String,
    /// People who follow them.
    pub follower_count: i64,
    /// Whether the viewer follows them.
    pub followed_by_me: bool,
}

/// A hashtag and how much it was used lately.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct TrendingTag {
    /// Lower-case, without the `#`.
    pub tag: String,
    /// Quips using it in the last week.
    pub count: i64,
}

/// What the right-hand column shows.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct Discover {
    /// Tags in use, most used first.
    pub trending: Vec<TrendingTag>,
    /// People worth following.
    pub who_to_follow: Vec<PersonCard>,
}

/// Search results.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct SearchResults {
    /// Matching people.
    pub people: Vec<PersonCard>,
    /// Matching quips.
    pub quips: QuipPage,
}

/// Something that happened to the viewer.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    /// UUIDv7.
    pub id: Uuid,
    /// What happened.
    pub kind: NotificationKind,
    /// Who did it.
    pub actor: QuipAuthor,
    /// The quip involved, when there is one.
    pub quip: Option<NotificationQuip>,
    /// Whether it was seen.
    pub read: bool,
    /// When.
    pub created_at: DateTime<Utc>,
}

/// The quip a notification is about, in brief.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct NotificationQuip {
    /// Quip id.
    pub id: Uuid,
    /// Its text.
    pub body: String,
}

/// What happened.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub enum NotificationKind {
    /// Someone wrote `@you`.
    Mention,
    /// Someone replied.
    Reply,
    /// Someone liked a quip.
    Like,
    /// Someone reposted a quip.
    Repost,
    /// Someone quoted a quip.
    Quote,
    /// Someone followed you.
    Follow,
}

impl NotificationKind {
    /// The stored name.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Mention => "mention",
            Self::Reply => "reply",
            Self::Like => "like",
            Self::Repost => "repost",
            Self::Quote => "quote",
            Self::Follow => "follow",
        }
    }
}

/// A page of notifications, newest first.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct NotificationPage {
    /// The notifications.
    pub notifications: Vec<Notification>,
    /// Pass as `before` for the next page.
    pub next_cursor: Option<Uuid>,
    /// Unseen ones, in total.
    pub unread: i64,
}

/// A quip to write.
#[derive(Debug, Clone, Default, Deserialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct NewQuip {
    /// Plain text.
    pub body: String,
    /// The quip this answers.
    pub parent_id: Option<Uuid>,
    /// The quip this quotes.
    pub quote_id: Option<Uuid>,
    /// Pictures or one video, already uploaded.
    #[serde(default)]
    pub media: Vec<Media>,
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

/// What a profile lists.
#[derive(Debug, Clone, Copy, Default, Deserialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub enum ProfileTab {
    /// Their quips and reposts.
    #[default]
    Quips,
    /// Their replies.
    Replies,
    /// Their quips with pictures or video.
    Media,
}

/// What a list of quips selects.
#[derive(Debug, Clone)]
pub enum QuipFilter {
    /// The feed: top-level quips and reposts.
    Feed(FeedTab),
    /// One person's quips, replies or media.
    Author(Uuid, ProfileTab),
    /// The pinned quip.
    Pinned,
    /// Quips with a hashtag (lower-case, no `#`).
    Tag(String),
    /// Quips whose text contains the words.
    Search(String),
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
    /// New display name; empty goes back to the account's name.
    pub display_name: Option<String>,
    /// New picture, a static file id; empty goes back to the account's picture.
    pub avatar_file_id: Option<String>,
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
    /// The viewer may not do that to this person.
    #[error("that is not allowed")]
    Forbidden,
    /// Someone else has the handle.
    #[error("that handle is taken")]
    HandleTaken,
    /// Too many of the same action in a short while.
    #[error("slow down for a moment")]
    TooMany,
    /// The store failed.
    #[error("quips are unavailable")]
    Internal(#[source] Box<dyn std::error::Error + Send + Sync>),
}

/// A file kept by the app's file store, as far as quips need to know.
#[derive(Debug, Clone)]
pub struct StoredFile {
    /// The account that uploaded it.
    pub owner_id: String,
    /// Its mime type, as declared at upload.
    pub content_type: String,
    /// Whether the bytes arrived.
    pub uploaded: bool,
}

/// The actions that are counted against a short-term limit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RateKind {
    /// Posting or replying.
    Post,
    /// Following someone.
    Follow,
    /// Reporting a quip.
    Report,
}

/// One report, for the official account to read.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct ReportEntry {
    /// The reported quip.
    pub quip_id: Uuid,
    /// Its text.
    pub body: String,
    /// Who wrote it.
    pub author: QuipAuthor,
    /// Who reported it.
    pub reporter: QuipAuthor,
    /// The reason given.
    pub reason: String,
    /// When.
    pub created_at: DateTime<Utc>,
    /// Whether the quip has since been deleted.
    pub deleted: bool,
}

/// What the moderators are told about a new report.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReportNotice {
    /// The reported quip.
    pub quip_id: Uuid,
    /// The reporter's account id.
    pub reporter_user_id: String,
    /// The handle of the quip's writer.
    pub author_handle: String,
    /// The start of the quip's text.
    pub excerpt: String,
    /// The reason the reporter gave, cleaned.
    pub reason: String,
}
