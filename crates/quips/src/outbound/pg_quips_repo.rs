//! Postgres storage for quips.

#[cfg(test)]
mod test;

use chrono::{DateTime, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::{
    models::{FeedTab, Profile, ProfileUpdate, Quip, QuipAuthor, QuipFilter, QuipsError},
    ports::QuipsRepo,
};

/// Quips in the app's Postgres database.
#[derive(Clone)]
pub struct PgQuipsRepo {
    pool: PgPool,
}

impl PgQuipsRepo {
    /// Build the repository.
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn internal(error: sqlx::Error) -> QuipsError {
    QuipsError::Internal(Box::new(error))
}

/// A handle made from the account's name, never from its email address.
fn handle_base(name: &str) -> Option<String> {
    let slug: String = name
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(15)
        .collect::<String>()
        .to_ascii_lowercase();
    (slug.len() >= 3).then_some(slug)
}

struct QuipRow {
    id: Uuid,
    parent_id: Option<Uuid>,
    body: String,
    created_at: DateTime<Utc>,
    author_id: Uuid,
    handle: String,
    name: String,
    avatar_url: Option<String>,
    like_count: i64,
    reply_count: i64,
    liked_by_me: bool,
}

impl QuipsRepo for PgQuipsRepo {
    async fn ensure_profile(&self, user_id: &str) -> Result<Uuid, QuipsError> {
        let found = sqlx::query_scalar!("SELECT id FROM quip_profile WHERE user_id = $1", user_id)
            .fetch_optional(&self.pool)
            .await
            .map_err(internal)?;
        if let Some(id) = found {
            return Ok(id);
        }
        let name = sqlx::query_scalar!(
            r#"SELECT concat_ws('', i.first_name, i.last_name) AS "name!"
               FROM "User" u
               LEFT JOIN macro_user_info i ON i.macro_user_id = u.macro_user_id
               WHERE u.id = $1"#,
            user_id
        )
        .fetch_optional(&self.pool)
        .await
        .map_err(internal)?
        .ok_or(QuipsError::NotFound)?;

        let mut handle = handle_base(&name).filter(|h| {
            !matches!(
                h.as_str(),
                "admin" | "quewd" | "quips" | "support" | "official"
            )
        });
        for _ in 0..5 {
            let id = Uuid::now_v7();
            let random = id.simple().to_string();
            let tail = &random[random.len() - 6..];
            let candidate = handle.take().unwrap_or_else(|| {
                let base = handle_base(&name).unwrap_or_else(|| "member".to_string());
                format!("{}_{tail}", &base[..base.len().min(13)])
            });
            // A clash on either key inserts nothing; the read below tells
            // whether this account already has its profile.
            sqlx::query!(
                "INSERT INTO quip_profile (id, user_id, handle) VALUES ($1, $2, $3)
                 ON CONFLICT DO NOTHING",
                id,
                user_id,
                candidate
            )
            .execute(&self.pool)
            .await
            .map_err(internal)?;
            let found =
                sqlx::query_scalar!("SELECT id FROM quip_profile WHERE user_id = $1", user_id)
                    .fetch_optional(&self.pool)
                    .await
                    .map_err(internal)?;
            if let Some(id) = found {
                return Ok(id);
            }
        }
        Err(QuipsError::Internal("no free handle".into()))
    }

    async fn shares_space(&self, user_id: &str, other_id: &str) -> Result<bool, QuipsError> {
        sqlx::query_scalar!(
            r#"SELECT EXISTS (
                 SELECT 1 FROM team_user a JOIN team_user b ON b.team_id = a.team_id
                 WHERE a.user_id = $1 AND b.user_id = $2
               ) OR EXISTS (
                 SELECT 1 FROM comms_channel_participants a
                 JOIN comms_channel_participants b ON b.channel_id = a.channel_id
                 WHERE a.user_id = $1 AND b.user_id = $2
                   AND a.left_at IS NULL AND b.left_at IS NULL
               ) AS "shares!""#,
            user_id,
            other_id
        )
        .fetch_one(&self.pool)
        .await
        .map_err(internal)
    }

    async fn profile_by_handle(&self, handle: &str) -> Result<Option<Uuid>, QuipsError> {
        sqlx::query_scalar!("SELECT id FROM quip_profile WHERE handle = $1", handle)
            .fetch_optional(&self.pool)
            .await
            .map_err(internal)
    }

    async fn profile(&self, viewer: Uuid, id: Uuid) -> Result<Option<Profile>, QuipsError> {
        let row = sqlx::query!(
            r#"SELECT p.id, p.user_id, p.handle, p.bio, p.created_at,
                   COALESCE(NULLIF(btrim(concat_ws(' ', i.first_name, i.last_name)), ''), p.handle) AS "name!",
                   i.profile_picture AS "avatar_url?",
                   (SELECT count(*) FROM quip_follow f WHERE f.followed_id = p.id) AS "follower_count!",
                   (SELECT count(*) FROM quip_follow f WHERE f.follower_id = p.id) AS "following_count!",
                   EXISTS (SELECT 1 FROM quip_follow f WHERE f.follower_id = $1 AND f.followed_id = p.id) AS "followed_by_me!"
               FROM quip_profile p
               JOIN "User" u ON u.id = p.user_id
               LEFT JOIN macro_user_info i ON i.macro_user_id = u.macro_user_id
               WHERE p.id = $2"#,
            viewer,
            id
        )
        .fetch_optional(&self.pool)
        .await
        .map_err(internal)?;
        Ok(row.map(|r| Profile {
            is_me: r.id == viewer,
            id: r.id,
            user_id: r.user_id,
            handle: r.handle,
            name: r.name,
            avatar_url: r.avatar_url,
            bio: r.bio,
            joined_at: r.created_at,
            follower_count: r.follower_count,
            following_count: r.following_count,
            followed_by_me: r.followed_by_me,
        }))
    }

    async fn update_profile(&self, id: Uuid, update: &ProfileUpdate) -> Result<(), QuipsError> {
        sqlx::query!(
            "UPDATE quip_profile SET handle = COALESCE($2, handle), bio = COALESCE($3, bio)
             WHERE id = $1",
            id,
            update.handle,
            update.bio
        )
        .execute(&self.pool)
        .await
        .map_err(|error| match error.as_database_error() {
            Some(db) if db.is_unique_violation() => QuipsError::HandleTaken,
            _ => internal(error),
        })?;
        Ok(())
    }

    async fn quips(
        &self,
        viewer: Uuid,
        filter: QuipFilter,
        before: Option<Uuid>,
        limit: i64,
    ) -> Result<Vec<Quip>, QuipsError> {
        // One query per shape, so each keeps to its own index.
        macro_rules! select {
            ($tail:literal, $($arg:expr),*) => {
                sqlx::query_as!(
                    QuipRow,
                    r#"SELECT q.id, q.parent_id, q.body, q.created_at, q.author_id, p.handle,
                           COALESCE(NULLIF(btrim(concat_ws(' ', i.first_name, i.last_name)), ''), p.handle) AS "name!",
                           i.profile_picture AS "avatar_url?",
                           (SELECT count(*) FROM quip_like l WHERE l.quip_id = q.id) AS "like_count!",
                           (SELECT count(*) FROM quip r WHERE r.parent_id = q.id AND r.deleted_at IS NULL) AS "reply_count!",
                           EXISTS (SELECT 1 FROM quip_like l WHERE l.quip_id = q.id AND l.profile_id = $1) AS "liked_by_me!"
                       FROM quip q
                       JOIN quip_profile p ON p.id = q.author_id
                       JOIN "User" u ON u.id = p.user_id
                       LEFT JOIN macro_user_info i ON i.macro_user_id = u.macro_user_id
                       WHERE q.deleted_at IS NULL AND "# + $tail,
                    viewer,
                    $($arg),*
                )
                .fetch_all(&self.pool)
                .await
            };
        }
        let rows = match filter {
            QuipFilter::Feed(FeedTab::Latest) => select!(
                "q.parent_id IS NULL AND ($2::uuid IS NULL OR q.id < $2) ORDER BY q.id DESC LIMIT $3",
                before,
                limit
            ),
            QuipFilter::Feed(FeedTab::Following) => select!(
                "q.parent_id IS NULL AND ($2::uuid IS NULL OR q.id < $2)
                 AND (q.author_id = $1 OR EXISTS (SELECT 1 FROM quip_follow f
                      WHERE f.follower_id = $1 AND f.followed_id = q.author_id))
                 ORDER BY q.id DESC LIMIT $3",
                before,
                limit
            ),
            QuipFilter::Author(author) => select!(
                "q.author_id = $2 AND ($3::uuid IS NULL OR q.id < $3) ORDER BY q.id DESC LIMIT $4",
                author,
                before,
                limit
            ),
            QuipFilter::Replies(parent) => select!(
                "q.parent_id = $2 AND ($3::uuid IS NULL OR q.id > $3) ORDER BY q.id LIMIT $4",
                parent,
                before,
                limit
            ),
            QuipFilter::One(id) => select!("q.id = $2 LIMIT $3", id, limit),
        }
        .map_err(internal)?;
        Ok(rows
            .into_iter()
            .map(|r| Quip {
                id: r.id,
                parent_id: r.parent_id,
                body: r.body,
                created_at: r.created_at,
                is_mine: r.author_id == viewer,
                author: QuipAuthor {
                    profile_id: r.author_id,
                    handle: r.handle,
                    name: r.name,
                    avatar_url: r.avatar_url,
                },
                like_count: r.like_count,
                reply_count: r.reply_count,
                liked_by_me: r.liked_by_me,
            })
            .collect())
    }

    async fn insert_quip(
        &self,
        id: Uuid,
        author: Uuid,
        parent: Option<Uuid>,
        body: &str,
    ) -> Result<(), QuipsError> {
        sqlx::query!(
            "INSERT INTO quip (id, author_id, parent_id, body) VALUES ($1, $2, $3, $4)",
            id,
            author,
            parent,
            body
        )
        .execute(&self.pool)
        .await
        .map_err(internal)?;
        Ok(())
    }

    async fn delete_quip(&self, author: Uuid, id: Uuid) -> Result<bool, QuipsError> {
        let done = sqlx::query!(
            "UPDATE quip SET deleted_at = now()
             WHERE id = $1 AND author_id = $2 AND deleted_at IS NULL",
            id,
            author
        )
        .execute(&self.pool)
        .await
        .map_err(internal)?;
        Ok(done.rows_affected() == 1)
    }

    async fn set_like(&self, viewer: Uuid, quip: Uuid, liked: bool) -> Result<(), QuipsError> {
        if liked {
            sqlx::query!(
                "INSERT INTO quip_like (quip_id, profile_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
                quip,
                viewer
            )
            .execute(&self.pool)
            .await
        } else {
            sqlx::query!(
                "DELETE FROM quip_like WHERE quip_id = $1 AND profile_id = $2",
                quip,
                viewer
            )
            .execute(&self.pool)
            .await
        }
        .map_err(internal)?;
        Ok(())
    }

    async fn set_follow(
        &self,
        follower: Uuid,
        followed: Uuid,
        following: bool,
    ) -> Result<(), QuipsError> {
        if following {
            sqlx::query!(
                "INSERT INTO quip_follow (follower_id, followed_id) VALUES ($1, $2)
                 ON CONFLICT DO NOTHING",
                follower,
                followed
            )
            .execute(&self.pool)
            .await
        } else {
            sqlx::query!(
                "DELETE FROM quip_follow WHERE follower_id = $1 AND followed_id = $2",
                follower,
                followed
            )
            .execute(&self.pool)
            .await
        }
        .map_err(internal)?;
        Ok(())
    }
}
