//! The service: validation and ownership rules over a [`QuipsRepo`].

use uuid::Uuid;

use super::{
    models::{FeedTab, Profile, ProfileUpdate, Quip, QuipFilter, QuipPage, QuipThread, QuipsError},
    ports::{DirectMessages, QuipsRepo},
};

/// Characters in one quip.
pub const MAX_BODY: usize = 280;
/// Characters in a bio.
pub const MAX_BIO: usize = 160;
const PAGE: i64 = 30;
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
        if is_blank(&body) {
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
        self.visible(viewer, id).await?;
        self.repo.set_like(viewer, id, liked).await?;
        self.visible(viewer, id).await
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
        messages.open(user_id, &profile.user_id).await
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
        if let Some(handle) = &handle
            && !valid_handle(handle)
        {
            return Err(QuipsError::Invalid(
                "a handle is 3 to 20 letters, numbers or underscores",
            ));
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
