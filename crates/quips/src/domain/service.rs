//! The service: validation and ownership rules over a [`QuipsRepo`].

use uuid::Uuid;

use super::{
    models::{
        Discover, FeedTab, FeedTopicState, MediaKind, NewQuip, NotificationKind,
        NotificationPage, Profile, ProfileTab, ProfileUpdate, Quip, QuipAuthor, QuipFilter,
        QuipPage, QuipThread, QuipsError, RateKind, ReportEntry, ReportNotice, SearchResults,
        SourceRequest, SourceTopic,
    },
    ports::{DirectMessages, QuipsRepo, StoredQuip},
};

/// Characters in one quip.
pub const MAX_BODY: usize = 280;
/// Characters in a bio.
pub const MAX_BIO: usize = 160;
/// Pictures on one quip.
pub const MAX_IMAGES: usize = 4;
/// Longest display name.
pub const MAX_DISPLAY_NAME: usize = 50;
const PAGE: i64 = 30;
/// Stands in for the text of a quip that is only pictures, video or a quote;
/// stored bodies are never empty. The apps show nothing for it.
pub const EMPTY_BODY: &str = "\u{200B}";
/// Most posts, follows and reports one person can make in `RATE_WINDOW` seconds.
const RATE_WINDOW: i64 = 60;
const MAX_POSTS: i64 = 10;
const MAX_FOLLOWS: i64 = 30;
const MAX_REPORTS: i64 = 10;
const MAX_SOURCE_REQUESTS: i64 = 5;
/// Most source-feed quips on one page of the feed: a third of it, so real
/// people's quips always lead and fill most of the page.
pub const SOURCE_SHARE: i64 = 10;
/// Handles that start with this belong to source feeds; no person may take one.
pub const SOURCE_HANDLE_PREFIX: &str = "feed_";
const RESERVED_NAMES: [&str; 5] = ["quewd", "support", "admin", "official", "quips"];
const RESERVED_HANDLES: [&str; 6] = ["me", "admin", "quewd", "quips", "support", "official"];

/// Nothing a reader would see: spaces and zero-width or filler characters.
fn is_blank(text: &str) -> bool {
    text.chars().all(|c| {
        c.is_whitespace()
            || matches!(c, '\u{00AD}' | '\u{034F}' | '\u{115F}' | '\u{1160}' | '\u{180E}'
                | '\u{200B}'..='\u{200F}' | '\u{2060}'..='\u{2064}' | '\u{2800}'
                | '\u{3164}' | '\u{FE00}'..='\u{FE0F}' | '\u{FEFF}' | '\u{FFA0}')
    })
}

/// Trim, drop control and text-direction characters, keep at most one blank
/// line in a row.
pub fn clean_text(text: &str) -> String {
    let mut out = String::new();
    let mut newlines = 0;
    for c in text.replace("\r\n", "\n").trim().chars() {
        let direction = matches!(c, '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}');
        if direction || (c.is_control() && c != '\n') {
            continue;
        }
        newlines = if c == '\n' { newlines + 1 } else { 0 };
        if newlines <= 2 {
            out.push(c);
        }
    }
    out
}

fn valid_handle(handle: &str) -> bool {
    (3..=20).contains(&handle.len())
        && handle
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

fn valid_file_id(id: &str) -> bool {
    (8..=80).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// The word that starts at `start` in `text`, made of `[a-z0-9_]`.
fn word(text: &[char], start: usize, max: usize) -> String {
    text[start..]
        .iter()
        .take_while(|c| c.is_ascii_alphanumeric() || **c == '_')
        .take(max)
        .collect::<String>()
        .to_ascii_lowercase()
}

/// The `#tags` and `@handles` in a quip, lower-case and without repeats.
/// A marker only counts at the start of a word, so an address is no mention.
pub fn tags_and_mentions(body: &str) -> (Vec<String>, Vec<String>) {
    let chars: Vec<char> = body.chars().collect();
    let (mut tags, mut mentions) = (Vec::new(), Vec::new());
    for (i, c) in chars.iter().enumerate() {
        if !matches!(c, '#' | '@') {
            continue;
        }
        if i > 0 && (chars[i - 1].is_alphanumeric() || chars[i - 1] == '_') {
            continue;
        }
        let name = word(&chars, i + 1, if *c == '#' { 40 } else { 20 });
        if *c == '#' && !name.is_empty() && !name.chars().all(|c| c.is_ascii_digit()) {
            if !tags.contains(&name) && tags.len() < 10 {
                tags.push(name);
            }
        } else if *c == '@' && name.len() >= 3 && !mentions.contains(&name) && mentions.len() < 10 {
            mentions.push(name);
        }
    }
    (tags, mentions)
}

/// Quips for one repository.
pub struct QuipsService<R> {
    repo: R,
    /// Whether source feeds show at all (the switch).
    sources_on: bool,
}

/// Where the feed reader is in the feed.
#[derive(Debug, Clone, Copy, Default)]
pub struct FeedPosition {
    /// People's quips older than this.
    pub before: Option<Uuid>,
    /// Source-feed quips older than this.
    pub source_before: Option<Uuid>,
    /// No people's quips are left; only source-feed quips follow.
    pub people_done: bool,
}

impl<R: QuipsRepo> QuipsService<R> {
    /// Build the service, with source feeds off.
    pub fn new(repo: R) -> Self {
        Self {
            repo,
            sources_on: false,
        }
    }

    /// Build the service with source feeds on or off.
    pub fn with_source_feeds(repo: R, sources_on: bool) -> Self {
        Self { repo, sources_on }
    }

    /// Tell `recipient` something, unless it is a source feed: nobody reads
    /// a source feed's notifications.
    async fn tell(
        &self,
        recipient: &QuipAuthor,
        actor: Uuid,
        kind: NotificationKind,
        quip: Option<Uuid>,
    ) -> Result<(), QuipsError> {
        if recipient.source.is_some() {
            return Ok(());
        }
        self.repo
            .notify(recipient.profile_id, actor, kind, quip)
            .await
    }

    async fn page(
        &self,
        viewer: Uuid,
        filter: QuipFilter,
        before: Option<Uuid>,
    ) -> Result<QuipPage, QuipsError> {
        let mut quips = self.repo.quips(viewer, filter, before, PAGE + 1).await?;
        let more = quips.len() as i64 > PAGE;
        quips.truncate(PAGE as usize);
        let next_cursor = quips.last().filter(|_| more).map(|q| q.cursor);
        Ok(QuipPage {
            quips,
            next_cursor,
            next_source_cursor: None,
        })
    }

    async fn visible(&self, viewer: Uuid, id: Uuid) -> Result<Quip, QuipsError> {
        self.repo
            .quips(viewer, QuipFilter::One(id), None, 1)
            .await?
            .pop()
            .ok_or(QuipsError::NotFound)
    }

    /// The community feed: people's quips first, then at most
    /// [`SOURCE_SHARE`] quips of the source feeds the viewer follows.
    pub async fn feed(
        &self,
        user_id: &str,
        tab: FeedTab,
        before: Option<Uuid>,
    ) -> Result<QuipPage, QuipsError> {
        self.feed_at(
            user_id,
            tab,
            FeedPosition {
                before,
                ..FeedPosition::default()
            },
        )
        .await
    }

    /// The feed from a position; see [`Self::feed`].
    pub async fn feed_at(
        &self,
        user_id: &str,
        tab: FeedTab,
        at: FeedPosition,
    ) -> Result<QuipPage, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let first = at.before.is_none() && !at.people_done;
        let mut page = if at.people_done {
            QuipPage {
                quips: Vec::new(),
                next_cursor: None,
                next_source_cursor: None,
            }
        } else {
            self.people_page(viewer, tab, at.before).await?
        };
        if self.sources_on && (first || at.source_before.is_some()) {
            if first {
                self.repo.onboard_sources(viewer).await?;
            }
            let mut sources = self
                .repo
                .quips(viewer, QuipFilter::Sources, at.source_before, SOURCE_SHARE + 1)
                .await?;
            let more = sources.len() as i64 > SOURCE_SHARE;
            sources.truncate(SOURCE_SHARE as usize);
            page.next_source_cursor = sources.last().filter(|_| more).map(|q| q.cursor);
            page.quips.extend(sources);
        }
        Ok(page)
    }

    async fn people_page(
        &self,
        viewer: Uuid,
        tab: FeedTab,
        before: Option<Uuid>,
    ) -> Result<QuipPage, QuipsError> {
        let mut page = self.page(viewer, QuipFilter::Feed(tab), before).await?;
        if matches!(tab, FeedTab::Latest) {
            // The official welcome post stays on top of the first page, and shows once.
            if let Some(pinned) = self
                .repo
                .quips(viewer, QuipFilter::Pinned, None, 1)
                .await?
                .pop()
            {
                page.quips
                    .retain(|q| q.id != pinned.id || q.reposted_by.is_some());
                if before.is_none() {
                    page.quips.insert(0, pinned);
                }
            }
        }
        Ok(page)
    }

    /// Post a quip with just text, or a reply when `parent` is given.
    pub async fn post_text(
        &self,
        user_id: &str,
        body: &str,
        parent: Option<Uuid>,
    ) -> Result<Quip, QuipsError> {
        self.create(
            user_id,
            NewQuip {
                body: body.to_string(),
                parent_id: parent,
                ..NewQuip::default()
            },
        )
        .await
    }

    /// Post a quip: text, with pictures or a video, a reply, or a quote.
    pub async fn post(
        &self,
        user_id: &str,
        new: NewQuip,
        files: &impl DirectMessages,
    ) -> Result<Quip, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        self.limit(viewer, RateKind::Post, MAX_POSTS).await?;
        for media in &new.media {
            let kind = if media.kind == MediaKind::Video {
                "video/"
            } else {
                "image/"
            };
            self.check_file(files, user_id, &media.file_id, kind)
                .await?;
        }
        self.create(user_id, new).await
    }

    /// Fail with `TooMany` when `who` did `kind` at least `max` times lately.
    async fn limit(&self, who: Uuid, kind: RateKind, max: i64) -> Result<(), QuipsError> {
        if self.repo.recent_actions(who, kind, RATE_WINDOW).await? >= max {
            return Err(QuipsError::TooMany);
        }
        Ok(())
    }

    /// The file must exist in the file store, belong to this account and be of the right sort.
    /// Whether the upload finished is not checked: nothing marks uploads finished on Hetzner.
    async fn check_file(
        &self,
        files: &impl DirectMessages,
        user_id: &str,
        id: &str,
        content_type_prefix: &str,
    ) -> Result<(), QuipsError> {
        match files.file(id).await? {
            Some(file)
                if file.owner_id == user_id
                    && file.content_type.starts_with(content_type_prefix) =>
            {
                Ok(())
            }
            _ => Err(QuipsError::Invalid("that file cannot be used")),
        }
    }

    async fn create(&self, user_id: &str, new: NewQuip) -> Result<Quip, QuipsError> {
        let mut body = clean_text(&new.body);
        let has_media = !new.media.is_empty();
        if is_blank(&body) {
            if !has_media && new.quote_id.is_none() {
                return Err(QuipsError::Invalid("write something first"));
            }
            body = EMPTY_BODY.to_string();
        }
        if super::moderation::is_blocked(&body) {
            return Err(QuipsError::Invalid(
                "that quip breaks the community rules, so it was not posted",
            ));
        }
        if body.chars().count() > MAX_BODY {
            return Err(QuipsError::Invalid("a quip is at most 280 characters"));
        }
        let videos = new
            .media
            .iter()
            .filter(|m| m.kind == MediaKind::Video)
            .count();
        if new.media.len() > MAX_IMAGES
            || (videos > 0 && new.media.len() > 1)
            || new.media.iter().any(|m| !valid_file_id(&m.file_id))
        {
            return Err(QuipsError::Invalid("add up to 4 pictures, or one video"));
        }
        if new.parent_id.is_some() && new.quote_id.is_some() {
            return Err(QuipsError::Invalid("a quip cannot reply and quote at once"));
        }
        let viewer = self.repo.ensure_profile(user_id).await?;
        let parent = match new.parent_id {
            Some(parent) => Some(self.visible(viewer, parent).await?),
            None => None,
        };
        let quoted = match new.quote_id {
            Some(quoted) => Some(self.visible(viewer, quoted).await?),
            None => None,
        };
        for other in parent.iter().chain(quoted.iter()) {
            if self
                .repo
                .blocked_between(viewer, other.author.profile_id)
                .await?
            {
                return Err(QuipsError::Forbidden);
            }
        }
        let (tags, mentions) = tags_and_mentions(&body);
        let id = Uuid::now_v7();
        let mentioned = self
            .repo
            .insert_quip(&StoredQuip {
                id,
                author: viewer,
                parent: parent.as_ref().map(|p| p.id),
                quote: quoted.as_ref().map(|q| q.id),
                body,
                media: new.media,
                tags,
                mentions,
            })
            .await?;
        if let Some(parent) = &parent {
            self.tell(&parent.author, viewer, NotificationKind::Reply, Some(id))
                .await?;
        }
        if let Some(quoted) = &quoted {
            self.tell(&quoted.author, viewer, NotificationKind::Quote, Some(id))
                .await?;
        }
        for person in mentioned {
            let already = parent
                .as_ref()
                .is_some_and(|p| p.author.profile_id == person)
                || quoted
                    .as_ref()
                    .is_some_and(|q| q.author.profile_id == person);
            if !already {
                self.repo
                    .notify(person, viewer, NotificationKind::Mention, Some(id))
                    .await?;
            }
        }
        self.visible(viewer, id).await
    }

    /// One quip with what it answers and its replies.
    pub async fn thread(
        &self,
        user_id: &str,
        id: Uuid,
        after: Option<Uuid>,
    ) -> Result<QuipThread, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let quip = self.visible(viewer, id).await?;
        let parent = match quip.parent_id {
            Some(parent) => self
                .repo
                .quips(viewer, QuipFilter::One(parent), None, 1)
                .await?
                .pop(),
            None => None,
        };
        let mut replies = self
            .repo
            .quips(viewer, QuipFilter::Replies(id), after, PAGE + 1)
            .await?;
        let next_cursor = if replies.len() as i64 > PAGE {
            replies.truncate(PAGE as usize);
            replies.last().map(|reply| reply.id)
        } else {
            None
        };
        Ok(QuipThread {
            parent,
            quip,
            replies,
            next_cursor,
        })
    }

    /// Delete the caller's own quip.
    pub async fn delete(&self, user_id: &str, id: Uuid) -> Result<(), QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        if self.repo.delete_quip(viewer, id).await? {
            Ok(())
        } else {
            Err(QuipsError::NotFound)
        }
    }

    /// Like or unlike a quip.
    pub async fn like(&self, user_id: &str, id: Uuid, liked: bool) -> Result<Quip, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let quip = self.visible(viewer, id).await?;
        self.repo.set_like(viewer, id, liked).await?;
        if liked {
            self.tell(&quip.author, viewer, NotificationKind::Like, Some(id))
                .await?;
        }
        self.visible(viewer, id).await
    }

    /// Repost a quip into your followers' feeds, or take the repost back.
    pub async fn repost(
        &self,
        user_id: &str,
        id: Uuid,
        reposted: bool,
    ) -> Result<Quip, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let quip = self.visible(viewer, id).await?;
        if quip.parent_id.is_some() {
            return Err(QuipsError::Invalid(
                "only quips can be reposted, not replies",
            ));
        }
        self.repo.set_repost(viewer, id, reposted).await?;
        if reposted {
            self.tell(&quip.author, viewer, NotificationKind::Repost, Some(id))
                .await?;
        }
        self.visible(viewer, id).await
    }

    /// Tell the moderators about a quip.
    pub async fn report(
        &self,
        user_id: &str,
        id: Uuid,
        reason: &str,
    ) -> Result<ReportNotice, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let quip = self.visible(viewer, id).await?;
        if quip.is_mine {
            return Err(QuipsError::Invalid("that is your own quip"));
        }
        self.limit(viewer, RateKind::Report, MAX_REPORTS).await?;
        let reason: String = clean_text(reason).chars().take(200).collect();
        tracing::warn!(quip = %id, reporter = %viewer, reason = %reason, "quip reported");
        self.repo.report(viewer, id, &reason).await?;
        Ok(ReportNotice {
            quip_id: id,
            reporter_user_id: user_id.to_owned(),
            author_handle: quip.author.handle.clone(),
            excerpt: quip.body.chars().take(200).collect(),
            reason,
        })
    }

    /// The newest reports; only the official account may read them.
    pub async fn reports(&self, user_id: &str) -> Result<Vec<ReportEntry>, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        if !self.repo.is_official(viewer).await? {
            return Err(QuipsError::NotFound);
        }
        self.repo.reports(100).await
    }

    /// Quips with a hashtag.
    pub async fn tag(
        &self,
        user_id: &str,
        tag: &str,
        before: Option<Uuid>,
    ) -> Result<QuipPage, QuipsError> {
        let tag = tag.trim().trim_start_matches('#').to_ascii_lowercase();
        let viewer = self.repo.ensure_profile(user_id).await?;
        if tag.is_empty() || tag.len() > 40 {
            return Ok(QuipPage {
                quips: Vec::new(),
                next_cursor: None,
                next_source_cursor: None,
            });
        }
        self.page(viewer, QuipFilter::Tag(tag), before).await
    }

    /// People and quips matching some words.
    pub async fn search(
        &self,
        user_id: &str,
        query: &str,
        before: Option<Uuid>,
    ) -> Result<SearchResults, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let query: String = clean_text(query).chars().take(80).collect();
        let query = query.trim().to_string();
        if query.chars().count() < 2 {
            return Ok(SearchResults {
                people: Vec::new(),
                quips: QuipPage {
                    quips: Vec::new(),
                    next_cursor: None,
                    next_source_cursor: None,
                },
            });
        }
        let people = if before.is_none() && !query.starts_with('#') {
            self.repo
                .search_people(viewer, query.trim_start_matches('@'), 8)
                .await?
        } else {
            Vec::new()
        };
        let mut quips = self.page(viewer, QuipFilter::Search(query), before).await?;
        let mut people = people;
        if !self.sources_on {
            people.retain(|p| p.author.source.is_none());
            quips.quips.retain(|q| q.author.source.is_none());
        }
        Ok(SearchResults { people, quips })
    }

    /// The right-hand column: trending tags and people to follow.
    pub async fn discover(&self, user_id: &str) -> Result<Discover, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let mut discover = self.repo.discover(viewer).await?;
        // Who to follow lists people; source feeds have their own Feeds list.
        discover.who_to_follow.retain(|p| p.author.source.is_none());
        Ok(discover)
    }

    /// The Feeds list: each topic, whether it shows, and how many feeds it has.
    /// Empty while source feeds are switched off.
    pub async fn source_topics(&self, user_id: &str) -> Result<Vec<FeedTopicState>, QuipsError> {
        if !self.sources_on {
            return Ok(Vec::new());
        }
        let viewer = self.repo.ensure_profile(user_id).await?;
        self.repo.source_topics(viewer).await
    }

    /// Turn a topic of the Feeds list on or off: follows or unfollows every
    /// source feed in it.
    pub async fn set_source_topic(
        &self,
        user_id: &str,
        topic: &str,
        enabled: bool,
    ) -> Result<Vec<FeedTopicState>, QuipsError> {
        if !self.sources_on {
            return Err(QuipsError::NotFound);
        }
        let topic = SourceTopic::parse(topic).ok_or(QuipsError::NotFound)?;
        let viewer = self.repo.ensure_profile(user_id).await?;
        // The starter follows come first, so they never undo this choice later.
        self.repo.onboard_sources(viewer).await?;
        self.repo.set_source_topic(viewer, topic, enabled).await?;
        self.repo.source_topics(viewer).await
    }

    /// The real person, or their team, asks to claim or remove a source feed.
    pub async fn source_request(
        &self,
        user_id: &str,
        who: &str,
        request: SourceRequest,
    ) -> Result<(), QuipsError> {
        let profile = self.profile(user_id, who).await?;
        if profile.source.is_none() {
            return Err(QuipsError::NotFound);
        }
        if !matches!(request.kind.as_str(), "claim" | "remove") {
            return Err(QuipsError::Invalid("ask to claim or to remove the feed"));
        }
        let contact = clean_text(&request.contact).replace('\n', " ");
        if !(3..=200).contains(&contact.chars().count()) {
            return Err(QuipsError::Invalid(
                "add an email address or an official link to reach you",
            ));
        }
        let note = clean_text(&request.note);
        if note.chars().count() > 500 {
            return Err(QuipsError::Invalid("a note is at most 500 characters"));
        }
        let viewer = self.repo.ensure_profile(user_id).await?;
        self.limit(viewer, RateKind::SourceRequest, MAX_SOURCE_REQUESTS)
            .await?;
        tracing::warn!(source = %profile.id, kind = %request.kind, "source feed request");
        self.repo
            .source_request(
                viewer,
                profile.id,
                &SourceRequest {
                    kind: request.kind,
                    contact,
                    note,
                },
            )
            .await
    }

    /// What happened to the caller.
    pub async fn notifications(
        &self,
        user_id: &str,
        before: Option<Uuid>,
    ) -> Result<NotificationPage, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let mut notifications = self.repo.notifications(viewer, before, PAGE + 1).await?;
        let next_cursor = if notifications.len() as i64 > PAGE {
            notifications.truncate(PAGE as usize);
            notifications.last().map(|n| n.id)
        } else {
            None
        };
        let unread = self.repo.unread_count(viewer).await?;
        Ok(NotificationPage {
            notifications,
            next_cursor,
            unread,
        })
    }

    /// How many notifications the caller has not seen.
    pub async fn unread(&self, user_id: &str) -> Result<i64, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        self.repo.unread_count(viewer).await
    }

    /// Mark the caller's notifications as seen.
    pub async fn mark_read(&self, user_id: &str) -> Result<(), QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        self.repo.mark_read(viewer).await
    }

    /// Mute (or unmute) a person: their quips leave your lists.
    pub async fn mute(&self, user_id: &str, who: &str, muted: bool) -> Result<Profile, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let id = self.resolve(viewer, who).await?;
        if id == viewer {
            return Err(QuipsError::Invalid("you cannot mute yourself"));
        }
        self.repo.set_mute(viewer, id, muted).await?;
        self.read_profile(viewer, id).await
    }

    /// Block (or unblock) a person.
    pub async fn block(
        &self,
        user_id: &str,
        who: &str,
        blocked: bool,
    ) -> Result<Profile, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let id = self.resolve(viewer, who).await?;
        if id == viewer {
            return Err(QuipsError::Invalid("you cannot block yourself"));
        }
        self.repo.set_block(viewer, id, blocked).await?;
        self.read_profile(viewer, id).await
    }

    /// The profile id `who` names: `me` or a handle. Never an account id,
    /// which holds an email address.
    async fn resolve(&self, viewer: Uuid, who: &str) -> Result<Uuid, QuipsError> {
        if who == "me" {
            return Ok(viewer);
        }
        self.repo
            .profile_by_handle(&who.to_ascii_lowercase())
            .await?
            .ok_or(QuipsError::NotFound)
    }

    /// The profile of an account the caller already knows from a team or a
    /// conversation, made when it has none. Anyone else is not found, the
    /// same as an account that does not exist.
    pub async fn lookup(&self, user_id: &str, account_id: &str) -> Result<Profile, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        if account_id == user_id {
            return self.read_profile(viewer, viewer).await;
        }
        if !self.repo.shares_space(user_id, account_id).await? {
            return Err(QuipsError::NotFound);
        }
        let id = self.repo.ensure_profile(account_id).await?;
        self.read_profile(viewer, id).await
    }

    async fn read_profile(&self, viewer: Uuid, id: Uuid) -> Result<Profile, QuipsError> {
        self.repo
            .profile(viewer, id)
            .await?
            .filter(|p| !p.blocked_me && (self.sources_on || p.source.is_none()))
            .ok_or(QuipsError::NotFound)
    }

    /// A person's profile.
    pub async fn profile(&self, user_id: &str, who: &str) -> Result<Profile, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let id = self.resolve(viewer, who).await?;
        self.read_profile(viewer, id).await
    }

    /// The direct message with the person `who` names; its channel id.
    pub async fn message(
        &self,
        user_id: &str,
        who: &str,
        messages: &impl DirectMessages,
    ) -> Result<String, QuipsError> {
        let profile = self.profile(user_id, who).await?;
        if profile.is_me {
            return Err(QuipsError::Invalid(
                "there is no conversation with yourself",
            ));
        }
        // A source feed has no account behind it, so nobody can message it.
        let Some(account) = profile.user_id.as_deref().filter(|_| profile.source.is_none())
        else {
            return Err(QuipsError::Invalid("a source feed cannot get messages"));
        };
        let viewer = self.repo.ensure_profile(user_id).await?;
        if self.repo.blocked_between(viewer, profile.id).await? {
            return Err(QuipsError::Forbidden);
        }
        messages.open(user_id, account).await
    }

    /// What a person wrote.
    pub async fn profile_quips(
        &self,
        user_id: &str,
        who: &str,
        tab: ProfileTab,
        before: Option<Uuid>,
    ) -> Result<QuipPage, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let id = self.resolve(viewer, who).await?;
        self.read_profile(viewer, id).await?;
        self.page(viewer, QuipFilter::Author(id, tab), before).await
    }

    /// Follow or unfollow a person.
    pub async fn follow(
        &self,
        user_id: &str,
        who: &str,
        following: bool,
    ) -> Result<Profile, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let id = self.resolve(viewer, who).await?;
        if id == viewer {
            return Err(QuipsError::Invalid("you cannot follow yourself"));
        }
        // Someone who blocked you looks the same as someone who does not exist.
        let target = self.read_profile(viewer, id).await?;
        if following && self.repo.blocked_between(viewer, id).await? {
            return Err(QuipsError::Forbidden);
        }
        if following {
            self.limit(viewer, RateKind::Follow, MAX_FOLLOWS).await?;
        }
        self.repo.set_follow(viewer, id, following).await?;
        if following && target.source.is_none() {
            self.repo
                .notify(id, viewer, NotificationKind::Follow, None)
                .await?;
        }
        self.read_profile(viewer, id).await
    }

    /// Change the caller's own handle or bio.
    pub async fn update_profile(
        &self,
        user_id: &str,
        update: ProfileUpdate,
        files: &impl DirectMessages,
    ) -> Result<Profile, QuipsError> {
        let handle = update
            .handle
            .map(|h| h.trim().trim_start_matches('@').to_ascii_lowercase());
        if let Some(handle) = &handle
            && !valid_handle(handle)
        {
            return Err(QuipsError::Invalid(
                "a handle is 3 to 20 letters, numbers or underscores",
            ));
        }
        let bio = update.bio.map(|b| clean_text(&b));
        if bio.as_deref().is_some_and(|b| b.contains('@')) {
            return Err(QuipsError::Invalid("a bio cannot contain an @"));
        }
        if bio.as_ref().is_some_and(|b| b.chars().count() > MAX_BIO) {
            return Err(QuipsError::Invalid("a bio is at most 160 characters"));
        }
        let display_name = update
            .display_name
            .map(|n| clean_text(&n).replace('\n', " "))
            .map(|n| if is_blank(&n) { String::new() } else { n });
        if display_name.as_deref().is_some_and(|n| n.contains('@')) {
            return Err(QuipsError::Invalid("a name cannot contain an @"));
        }
        if display_name
            .as_ref()
            .is_some_and(|n| n.chars().count() > MAX_DISPLAY_NAME)
        {
            return Err(QuipsError::Invalid("a name is at most 50 characters"));
        }
        let avatar_file_id = update.avatar_file_id.map(|a| a.trim().to_string());
        if avatar_file_id
            .as_ref()
            .is_some_and(|a| !a.is_empty() && !valid_file_id(a))
        {
            return Err(QuipsError::Invalid("that picture cannot be used"));
        }
        if let Some(file) = avatar_file_id.as_deref().filter(|a| !a.is_empty()) {
            self.check_file(files, user_id, file, "image/").await?;
        }
        let viewer = self.repo.ensure_profile(user_id).await?;
        if let Some(name) = display_name.as_deref()
            && RESERVED_NAMES.contains(&name.trim().to_lowercase().as_str())
            && !self.repo.is_official(viewer).await?
        {
            return Err(QuipsError::Invalid("that name is reserved"));
        }
        // Keeping your own reserved handle is fine; taking one is not.
        if let Some(handle) = &handle {
            let current = self.read_profile(viewer, viewer).await?.handle;
            if *handle != current
                && (RESERVED_HANDLES.contains(&handle.as_str())
                    || handle.starts_with(SOURCE_HANDLE_PREFIX))
            {
                return Err(QuipsError::HandleTaken);
            }
        }
        self.repo
            .update_profile(
                viewer,
                &ProfileUpdate {
                    handle,
                    bio,
                    display_name,
                    avatar_file_id,
                },
            )
            .await?;
        self.read_profile(viewer, viewer).await
    }
}
