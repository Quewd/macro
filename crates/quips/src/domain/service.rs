//! The service: validation and ownership rules over a [`QuipsRepo`].

use uuid::Uuid;

use super::{
    models::{FeedTab, Profile, ProfileUpdate, Quip, QuipFilter, QuipPage, QuipThread, QuipsError},
    ports::QuipsRepo,
};

/// Characters in one quip.
pub const MAX_BODY: usize = 280;
/// Characters in a bio.
pub const MAX_BIO: usize = 160;
const PAGE: i64 = 30;
const MAX_REPLIES: i64 = 200;
const RESERVED_HANDLES: [&str; 6] = ["me", "admin", "quewd", "quips", "support", "official"];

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

/// Quips for one repository.
pub struct QuipsService<R> {
    repo: R,
}

impl<R: QuipsRepo> QuipsService<R> {
    /// Build the service.
    pub fn new(repo: R) -> Self {
        Self { repo }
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
        let next_cursor = quips.last().filter(|_| more).map(|q| q.id);
        Ok(QuipPage { quips, next_cursor })
    }

    async fn visible(&self, viewer: Uuid, id: Uuid) -> Result<Quip, QuipsError> {
        self.repo
            .quips(viewer, QuipFilter::One(id), None, 1)
            .await?
            .pop()
            .ok_or(QuipsError::NotFound)
    }

    /// The community feed.
    pub async fn feed(
        &self,
        user_id: &str,
        tab: FeedTab,
        before: Option<Uuid>,
    ) -> Result<QuipPage, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        self.page(viewer, QuipFilter::Feed(tab), before).await
    }

    /// Post a quip, or a reply when `parent` is given.
    pub async fn post(
        &self,
        user_id: &str,
        body: &str,
        parent: Option<Uuid>,
    ) -> Result<Quip, QuipsError> {
        let body = clean_text(body);
        if body.is_empty() {
            return Err(QuipsError::Invalid("write something first"));
        }
        if body.chars().count() > MAX_BODY {
            return Err(QuipsError::Invalid("a quip is at most 280 characters"));
        }
        let viewer = self.repo.ensure_profile(user_id).await?;
        if let Some(parent) = parent {
            self.visible(viewer, parent).await?;
        }
        let id = Uuid::now_v7();
        self.repo.insert_quip(id, viewer, parent, &body).await?;
        self.visible(viewer, id).await
    }

    /// One quip with what it answers and its replies.
    pub async fn thread(&self, user_id: &str, id: Uuid) -> Result<QuipThread, QuipsError> {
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
        let replies = self
            .repo
            .quips(viewer, QuipFilter::Replies(id), None, MAX_REPLIES)
            .await?;
        Ok(QuipThread {
            parent,
            quip,
            replies,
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
        self.visible(viewer, id).await?;
        self.repo.set_like(viewer, id, liked).await?;
        self.visible(viewer, id).await
    }

    /// The profile id `who` names: `me`, a handle, or an account id (which
    /// makes that account's profile if it has none yet).
    async fn resolve(&self, viewer: Uuid, who: &str) -> Result<Uuid, QuipsError> {
        if who == "me" {
            return Ok(viewer);
        }
        if who.contains('|') {
            return self.repo.ensure_profile(who).await;
        }
        self.repo
            .profile_by_handle(&who.to_ascii_lowercase())
            .await?
            .ok_or(QuipsError::NotFound)
    }

    async fn read_profile(&self, viewer: Uuid, id: Uuid) -> Result<Profile, QuipsError> {
        self.repo
            .profile(viewer, id)
            .await?
            .ok_or(QuipsError::NotFound)
    }

    /// A person's profile.
    pub async fn profile(&self, user_id: &str, who: &str) -> Result<Profile, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let id = self.resolve(viewer, who).await?;
        self.read_profile(viewer, id).await
    }

    /// What a person wrote.
    pub async fn profile_quips(
        &self,
        user_id: &str,
        who: &str,
        before: Option<Uuid>,
    ) -> Result<QuipPage, QuipsError> {
        let viewer = self.repo.ensure_profile(user_id).await?;
        let id = self.resolve(viewer, who).await?;
        self.page(viewer, QuipFilter::Author(id), before).await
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
        self.repo.set_follow(viewer, id, following).await?;
        self.read_profile(viewer, id).await
    }

    /// Change the caller's own handle or bio.
    pub async fn update_profile(
        &self,
        user_id: &str,
        update: ProfileUpdate,
    ) -> Result<Profile, QuipsError> {
        let handle = update
            .handle
            .map(|h| h.trim().trim_start_matches('@').to_ascii_lowercase());
        if let Some(handle) = &handle {
            if !valid_handle(handle) {
                return Err(QuipsError::Invalid(
                    "a handle is 3 to 20 letters, numbers or underscores",
                ));
            }
        }
        let bio = update.bio.map(|b| clean_text(&b));
        if bio.as_ref().is_some_and(|b| b.chars().count() > MAX_BIO) {
            return Err(QuipsError::Invalid("a bio is at most 160 characters"));
        }
        let viewer = self.repo.ensure_profile(user_id).await?;
        // Keeping your own reserved handle is fine; taking one is not.
        if let Some(handle) = &handle {
            let current = self.read_profile(viewer, viewer).await?.handle;
            if *handle != current && RESERVED_HANDLES.contains(&handle.as_str()) {
                return Err(QuipsError::HandleTaken);
            }
        }
        self.repo
            .update_profile(viewer, &ProfileUpdate { handle, bio })
            .await?;
        self.read_profile(viewer, viewer).await
    }
}
