//! Postgres storage for quips.
//!
//! The feed, profile, tag and search queries are assembled at run time from fixed
//! fragments (who is muted or blocked, who is followed), so `query!` cannot check
//! them. They use `query_as` with `FromRow`; the database tests in `test` run each one.
#![allow(clippy::disallowed_methods)]

#[cfg(test)]
mod test;

use std::collections::HashMap;

use chrono::{DateTime, Utc};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use crate::domain::{
    models::{
        Discover, FeedTab, Media, MediaKind, Notification, NotificationKind, NotificationQuip,
        PersonCard, Profile, ProfileTab, ProfileUpdate, Quip, QuipAuthor, QuipFilter, QuipsError,
        QuotedQuip, RateKind, ReportEntry, TrendingTag,
    },
    ports::{QuipsRepo, StoredQuip},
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

/// A handle made from the account's name, never from its email address: a
/// "name" that is really an email (sign-up stored one there) makes none.
fn handle_base(name: &str) -> Option<String> {
    if name.contains('@') {
        return None;
    }
    let slug: String = name
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(15)
        .collect::<String>()
        .to_ascii_lowercase();
    (slug.len() >= 3).then_some(slug)
}

/// The columns that make a person, wherever they show up.
#[derive(FromRow)]
struct AuthorRow {
    id: Uuid,
    handle: String,
    name: String,
    avatar_url: Option<String>,
    avatar_file_id: Option<String>,
    official: bool,
}

impl From<AuthorRow> for QuipAuthor {
    fn from(r: AuthorRow) -> Self {
        Self {
            profile_id: r.id,
            handle: r.handle,
            name: r.name,
            avatar_url: r.avatar_url,
            avatar_file_id: r.avatar_file_id,
            official: r.official,
        }
    }
}

/// An entry of a list: which quip, and where it sits in the list.
#[derive(FromRow)]
struct ItemRow {
    cursor: Uuid,
    quip_id: Uuid,
    reposter_id: Option<Uuid>,
}

#[derive(FromRow)]
struct QuipRow {
    id: Uuid,
    parent_id: Option<Uuid>,
    body: String,
    created_at: DateTime<Utc>,
    author_id: Uuid,
    like_count: i64,
    reply_count: i64,
    repost_count: i64,
    liked_by_me: bool,
    reposted_by_me: bool,
    pinned: bool,
}

#[derive(FromRow)]
struct MediaRow {
    quip_id: Uuid,
    kind: String,
    file_id: String,
}

#[derive(FromRow)]
struct QuoteRow {
    quip_id: Uuid,
    id: Uuid,
    body: String,
    created_at: DateTime<Utc>,
    author_id: Uuid,
}

/// Who a profile row is, shown the same way everywhere: the name on the
/// Quips profile, else the account's name (either store). An account with no
/// name at all is "Quewd member": never its handle, never any part of its
/// email.
const AUTHOR_FROM: &str = r#"
    FROM quip_profile p
    JOIN "User" u ON u.id = p.user_id
    LEFT JOIN macro_user_info i ON i.macro_user_id = u.macro_user_id
    LEFT JOIN quip_profile_ext e ON e.profile_id = p.id"#;
const AUTHOR_COLUMNS: &str = r#"p.id, p.handle,
    COALESCE(NULLIF(btrim(e.display_name), ''), NULLIF(btrim(CASE WHEN concat_ws(' ', i.first_name, i.last_name) LIKE '%@%' THEN '' ELSE concat_ws(' ', i.first_name, i.last_name) END), ''), NULLIF(btrim(CASE WHEN u.name LIKE '%@%' THEN '' ELSE u.name END), ''), NULLIF(btrim(CASE WHEN concat_ws(' ', u."firstName", u."lastName") LIKE '%@%' THEN '' ELSE concat_ws(' ', u."firstName", u."lastName") END), ''), 'Quewd member') AS name,
    i.profile_picture AS avatar_url, e.avatar_file_id, COALESCE(e.official, false) AS official"#;

/// Nothing from someone the viewer ($1) blocked or who blocked the viewer.
fn not_blocked(author: &str) -> String {
    format!(
        "NOT EXISTS (SELECT 1 FROM quip_block b WHERE (b.profile_id = $1 AND b.blocked_id = {author}) \
         OR (b.profile_id = {author} AND b.blocked_id = $1))"
    )
}

/// Nothing from someone the viewer ($1) muted.
fn not_muted(author: &str) -> String {
    format!(
        "NOT EXISTS (SELECT 1 FROM quip_mute m WHERE m.profile_id = $1 AND m.muted_id = {author})"
    )
}

/// Both of the above, for lists the viewer chose by hand.
fn seen(author: &str) -> String {
    format!("{} AND {}", not_blocked(author), not_muted(author))
}

fn followed(author: &str) -> String {
    format!(
        "({author} = $1 OR EXISTS (SELECT 1 FROM quip_follow f WHERE f.follower_id = $1 AND f.followed_id = {author}))"
    )
}

/// The query behind one list: rows of (cursor, quip_id, reposter_id).
/// `$1` viewer, `$2` before, `$3` limit, `$4` a person or quip, `$5` text.
/// Only fixed text is put together here; every value is a bind parameter.
fn items_sql(filter: &QuipFilter) -> String {
    let before_q = "($2::uuid IS NULL OR q.id < $2)";
    let before_r = "($2::uuid IS NULL OR r.id < $2)";
    // Quips and the reposts of top-level quips, newest first, with a per-person condition.
    let mixed = |quip_cond: String, repost_cond: String| {
        format!(
            "(SELECT q.id AS cursor, q.id AS quip_id, NULL::uuid AS reposter_id FROM quip q
              WHERE q.parent_id IS NULL AND q.deleted_at IS NULL AND {before_q} AND {quip_cond}
              ORDER BY q.id DESC LIMIT $3)
             UNION ALL
             (SELECT r.id, r.quip_id, r.profile_id FROM quip_repost r JOIN quip q ON q.id = r.quip_id
              WHERE q.parent_id IS NULL AND q.deleted_at IS NULL AND {before_r} AND {repost_cond}
              ORDER BY r.id DESC LIMIT $3)
             ORDER BY cursor DESC LIMIT $3"
        )
    };
    match filter {
        QuipFilter::Feed(FeedTab::Latest) => mixed(
            seen("q.author_id"),
            format!("{} AND {}", seen("q.author_id"), seen("r.profile_id")),
        ),
        QuipFilter::Feed(FeedTab::Following) => mixed(
            format!("{} AND {}", followed("q.author_id"), seen("q.author_id")),
            format!(
                "{} AND {} AND {}",
                followed("r.profile_id"),
                seen("r.profile_id"),
                seen("q.author_id")
            ),
        ),
        QuipFilter::Author(_, ProfileTab::Quips) => mixed(
            "q.author_id = $4".to_string(),
            format!("r.profile_id = $4 AND {}", not_blocked("q.author_id")),
        ),
        QuipFilter::Author(_, ProfileTab::Replies) => format!(
            "SELECT q.id AS cursor, q.id AS quip_id, NULL::uuid AS reposter_id FROM quip q
             WHERE q.author_id = $4 AND q.parent_id IS NOT NULL AND q.deleted_at IS NULL AND {before_q}
             ORDER BY q.id DESC LIMIT $3"
        ),
        QuipFilter::Author(_, ProfileTab::Media) => format!(
            "SELECT q.id AS cursor, q.id AS quip_id, NULL::uuid AS reposter_id FROM quip q
             WHERE q.author_id = $4 AND q.deleted_at IS NULL AND {before_q}
               AND EXISTS (SELECT 1 FROM quip_media m WHERE m.quip_id = q.id)
             ORDER BY q.id DESC LIMIT $3"
        ),
        QuipFilter::Pinned => format!(
            "SELECT q.id AS cursor, q.id AS quip_id, NULL::uuid AS reposter_id
             FROM quip_pinned pn JOIN quip q ON q.id = pn.quip_id
             WHERE q.deleted_at IS NULL AND {} ORDER BY pn.created_at DESC LIMIT $3",
            seen("q.author_id")
        ),
        QuipFilter::Tag(_) => format!(
            "SELECT q.id AS cursor, q.id AS quip_id, NULL::uuid AS reposter_id
             FROM quip_hashtag h JOIN quip q ON q.id = h.quip_id
             WHERE h.tag = $5 AND q.deleted_at IS NULL AND {before_q} AND {}
             ORDER BY h.quip_id DESC LIMIT $3",
            seen("q.author_id")
        ),
        QuipFilter::Search(_) => format!(
            "SELECT q.id AS cursor, q.id AS quip_id, NULL::uuid AS reposter_id FROM quip q
             WHERE q.deleted_at IS NULL AND q.body ILIKE '%' || $5 || '%' AND {before_q} AND {}
             ORDER BY q.id DESC LIMIT $3",
            seen("q.author_id")
        ),
        QuipFilter::Replies(_) => format!(
            "SELECT q.id AS cursor, q.id AS quip_id, NULL::uuid AS reposter_id FROM quip q
             WHERE q.parent_id = $4 AND q.deleted_at IS NULL AND ($2::uuid IS NULL OR q.id > $2) AND {}
             ORDER BY q.id LIMIT $3",
            not_blocked("q.author_id")
        ),
        QuipFilter::One(_) => format!(
            "SELECT q.id AS cursor, q.id AS quip_id, NULL::uuid AS reposter_id FROM quip q
             WHERE q.id = $4 AND q.deleted_at IS NULL AND {} LIMIT $3",
            not_blocked("q.author_id")
        ),
    }
}

/// `%` and `_` typed by a person are not wildcards.
fn like_escape(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

fn media_kind(kind: &str) -> MediaKind {
    if kind == "video" {
        MediaKind::Video
    } else {
        MediaKind::Image
    }
}

fn notification_kind(kind: &str) -> NotificationKind {
    match kind {
        "mention" => NotificationKind::Mention,
        "reply" => NotificationKind::Reply,
        "repost" => NotificationKind::Repost,
        "quote" => NotificationKind::Quote,
        "follow" => NotificationKind::Follow,
        _ => NotificationKind::Like,
    }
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
        #[derive(FromRow)]
        struct Row {
            id: Uuid,
            user_id: String,
            handle: String,
            bio: String,
            created_at: DateTime<Utc>,
            name: String,
            avatar_url: Option<String>,
            avatar_file_id: Option<String>,
            display_name: Option<String>,
            official: bool,
            follower_count: i64,
            following_count: i64,
            quip_count: i64,
            followed_by_me: bool,
            muted_by_me: bool,
            blocked_by_me: bool,
            blocked_me: bool,
        }
        let row = sqlx::query_as::<_, Row>(&format!(
            r#"SELECT p.id, p.user_id, p.handle, p.bio, p.created_at,
                   COALESCE(NULLIF(btrim(e.display_name), ''), NULLIF(btrim(CASE WHEN concat_ws(' ', i.first_name, i.last_name) LIKE '%@%' THEN '' ELSE concat_ws(' ', i.first_name, i.last_name) END), ''), NULLIF(btrim(CASE WHEN u.name LIKE '%@%' THEN '' ELSE u.name END), ''), NULLIF(btrim(CASE WHEN concat_ws(' ', u."firstName", u."lastName") LIKE '%@%' THEN '' ELSE concat_ws(' ', u."firstName", u."lastName") END), ''), 'Quewd member') AS name,
                   i.profile_picture AS avatar_url, e.avatar_file_id, e.display_name,
                   COALESCE(e.official, false) AS official,
                   (SELECT count(*) FROM quip_follow f WHERE f.followed_id = p.id) AS follower_count,
                   (SELECT count(*) FROM quip_follow f WHERE f.follower_id = p.id) AS following_count,
                   (SELECT count(*) FROM quip q WHERE q.author_id = p.id AND q.parent_id IS NULL AND q.deleted_at IS NULL) AS quip_count,
                   EXISTS (SELECT 1 FROM quip_follow f WHERE f.follower_id = $1 AND f.followed_id = p.id) AS followed_by_me,
                   EXISTS (SELECT 1 FROM quip_mute m WHERE m.profile_id = $1 AND m.muted_id = p.id) AS muted_by_me,
                   EXISTS (SELECT 1 FROM quip_block b WHERE b.profile_id = $1 AND b.blocked_id = p.id) AS blocked_by_me,
                   EXISTS (SELECT 1 FROM quip_block b WHERE b.profile_id = p.id AND b.blocked_id = $1) AS blocked_me
               {AUTHOR_FROM}
               WHERE p.id = $2"#
        ))
        .bind(viewer)
        .bind(id)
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
            quip_count: r.quip_count,
            official: r.official,
            display_name: r.display_name,
            avatar_file_id: r.avatar_file_id,
            muted_by_me: r.muted_by_me,
            blocked_by_me: r.blocked_by_me,
            blocked_me: r.blocked_me,
        }))
    }

    async fn update_profile(&self, id: Uuid, update: &ProfileUpdate) -> Result<(), QuipsError> {
        let mut tx = self.pool.begin().await.map_err(internal)?;
        sqlx::query("UPDATE quip_profile SET handle = COALESCE($2, handle), bio = COALESCE($3, bio) WHERE id = $1")
            .bind(id)
            .bind(&update.handle)
            .bind(&update.bio)
            .execute(&mut *tx)
            .await
            .map_err(|error| match error.as_database_error() {
                Some(db) if db.is_unique_violation() => QuipsError::HandleTaken,
                _ => internal(error),
            })?;
        if update.display_name.is_some() || update.avatar_file_id.is_some() {
            // An empty value clears; an absent one stays.
            sqlx::query(
                "INSERT INTO quip_profile_ext (profile_id, display_name, avatar_file_id)
                 VALUES ($1, NULLIF($2, ''), NULLIF($3, ''))
                 ON CONFLICT (profile_id) DO UPDATE SET
                   display_name = CASE WHEN $4 THEN NULLIF($2, '') ELSE quip_profile_ext.display_name END,
                   avatar_file_id = CASE WHEN $5 THEN NULLIF($3, '') ELSE quip_profile_ext.avatar_file_id END",
            )
            .bind(id)
            .bind(&update.display_name)
            .bind(&update.avatar_file_id)
            .bind(update.display_name.is_some())
            .bind(update.avatar_file_id.is_some())
            .execute(&mut *tx)
            .await
            .map_err(internal)?;
        }
        tx.commit().await.map_err(internal)
    }

    async fn quips(
        &self,
        viewer: Uuid,
        filter: QuipFilter,
        before: Option<Uuid>,
        limit: i64,
    ) -> Result<Vec<Quip>, QuipsError> {
        let target = match &filter {
            QuipFilter::Author(id, _) | QuipFilter::Replies(id) | QuipFilter::One(id) => Some(*id),
            _ => None,
        };
        let text = match &filter {
            QuipFilter::Tag(tag) => Some(tag.clone()),
            QuipFilter::Search(words) => Some(like_escape(words)),
            _ => None,
        };
        let items: Vec<ItemRow> = sqlx::query_as(&items_sql(&filter))
            .bind(viewer)
            .bind(before)
            .bind(limit)
            .bind(target)
            .bind(text)
            .fetch_all(&self.pool)
            .await
            .map_err(internal)?;
        if items.is_empty() {
            return Ok(Vec::new());
        }

        let quip_ids: Vec<Uuid> = items.iter().map(|i| i.quip_id).collect();
        let rows: Vec<QuipRow> = sqlx::query_as(
            "SELECT q.id, q.parent_id, q.body, q.created_at, q.author_id,
                 (SELECT count(*) FROM quip_like l WHERE l.quip_id = q.id) AS like_count,
                 (SELECT count(*) FROM quip r WHERE r.parent_id = q.id AND r.deleted_at IS NULL) AS reply_count,
                 (SELECT count(*) FROM quip_repost rp WHERE rp.quip_id = q.id)
                   + (SELECT count(*) FROM quip_quote qq JOIN quip qd ON qd.id = qq.quip_id AND qd.deleted_at IS NULL
                      WHERE qq.quoted_id = q.id) AS repost_count,
                 EXISTS (SELECT 1 FROM quip_like l WHERE l.quip_id = q.id AND l.profile_id = $1) AS liked_by_me,
                 EXISTS (SELECT 1 FROM quip_repost rp WHERE rp.quip_id = q.id AND rp.profile_id = $1) AS reposted_by_me,
                 EXISTS (SELECT 1 FROM quip_pinned pn WHERE pn.quip_id = q.id) AS pinned
             FROM quip q WHERE q.id = ANY($2)",
        )
        .bind(viewer)
        .bind(&quip_ids)
        .fetch_all(&self.pool)
        .await
        .map_err(internal)?;
        let rows: HashMap<Uuid, QuipRow> = rows.into_iter().map(|r| (r.id, r)).collect();

        let quotes: Vec<QuoteRow> = sqlx::query_as(
            "SELECT qq.quip_id, qd.id, qd.body, qd.created_at, qd.author_id
             FROM quip_quote qq JOIN quip qd ON qd.id = qq.quoted_id
             WHERE qq.quip_id = ANY($1) AND qd.deleted_at IS NULL AND NOT EXISTS (
               SELECT 1 FROM quip_block b WHERE (b.profile_id = $2 AND b.blocked_id = qd.author_id)
                 OR (b.profile_id = qd.author_id AND b.blocked_id = $2))",
        )
        .bind(&quip_ids)
        .bind(viewer)
        .fetch_all(&self.pool)
        .await
        .map_err(internal)?;

        let mut media_ids = quip_ids.clone();
        media_ids.extend(quotes.iter().map(|q| q.id));
        let mut media: HashMap<Uuid, Vec<Media>> = HashMap::new();
        for m in sqlx::query_as::<_, MediaRow>(
            "SELECT quip_id, kind, file_id FROM quip_media WHERE quip_id = ANY($1) ORDER BY quip_id, position",
        )
        .bind(&media_ids)
        .fetch_all(&self.pool)
        .await
        .map_err(internal)?
        {
            media.entry(m.quip_id).or_default().push(Media {
                kind: media_kind(&m.kind),
                file_id: m.file_id,
            });
        }

        let mut people: Vec<Uuid> = rows.values().map(|r| r.author_id).collect();
        people.extend(items.iter().filter_map(|i| i.reposter_id));
        people.extend(quotes.iter().map(|q| q.author_id));
        let people = self.authors(&people).await?;
        let author = |id: Uuid| people.get(&id).cloned();

        let mut quoted: HashMap<Uuid, QuotedQuip> = HashMap::new();
        for q in quotes {
            if let Some(writer) = author(q.author_id) {
                quoted.insert(
                    q.quip_id,
                    QuotedQuip {
                        id: q.id,
                        body: q.body,
                        created_at: q.created_at,
                        author: writer,
                        media: media.get(&q.id).cloned().unwrap_or_default(),
                    },
                );
            }
        }

        let mut out = Vec::with_capacity(items.len());
        for item in items {
            let Some(r) = rows.get(&item.quip_id) else {
                continue;
            };
            let Some(writer) = author(r.author_id) else {
                continue;
            };
            out.push(Quip {
                id: r.id,
                parent_id: r.parent_id,
                body: r.body.clone(),
                created_at: r.created_at,
                is_mine: r.author_id == viewer,
                author: writer,
                like_count: r.like_count,
                reply_count: r.reply_count,
                liked_by_me: r.liked_by_me,
                repost_count: r.repost_count,
                reposted_by_me: r.reposted_by_me,
                media: media.get(&r.id).cloned().unwrap_or_default(),
                quote: quoted.get(&r.id).cloned(),
                reposted_by: item.reposter_id.and_then(author),
                pinned: r.pinned,
                cursor: item.cursor,
            });
        }
        Ok(out)
    }

    async fn insert_quip(&self, quip: &StoredQuip) -> Result<Vec<Uuid>, QuipsError> {
        let mut tx = self.pool.begin().await.map_err(internal)?;
        sqlx::query("INSERT INTO quip (id, author_id, parent_id, body) VALUES ($1, $2, $3, $4)")
            .bind(quip.id)
            .bind(quip.author)
            .bind(quip.parent)
            .bind(&quip.body)
            .execute(&mut *tx)
            .await
            .map_err(internal)?;
        if let Some(quoted) = quip.quote {
            sqlx::query("INSERT INTO quip_quote (quip_id, quoted_id) VALUES ($1, $2)")
                .bind(quip.id)
                .bind(quoted)
                .execute(&mut *tx)
                .await
                .map_err(internal)?;
        }
        for (position, media) in quip.media.iter().enumerate() {
            sqlx::query(
                "INSERT INTO quip_media (id, quip_id, position, kind, file_id) VALUES ($1, $2, $3, $4, $5)",
            )
            .bind(Uuid::now_v7())
            .bind(quip.id)
            .bind(position as i16)
            .bind(media.kind.as_str())
            .bind(&media.file_id)
            .execute(&mut *tx)
            .await
            .map_err(internal)?;
        }
        if !quip.tags.is_empty() {
            sqlx::query(
                "INSERT INTO quip_hashtag (quip_id, tag) SELECT $1, t FROM unnest($2::text[]) AS t ON CONFLICT DO NOTHING",
            )
            .bind(quip.id)
            .bind(&quip.tags)
            .execute(&mut *tx)
            .await
            .map_err(internal)?;
        }
        let mentioned: Vec<Uuid> = if quip.mentions.is_empty() {
            Vec::new()
        } else {
            sqlx::query_scalar(
                "INSERT INTO quip_mention (quip_id, profile_id)
                 SELECT $1, p.id FROM quip_profile p
                 WHERE p.handle = ANY($2) AND p.id <> $3 AND NOT EXISTS (
                   SELECT 1 FROM quip_block b WHERE (b.profile_id = $3 AND b.blocked_id = p.id)
                     OR (b.profile_id = p.id AND b.blocked_id = $3))
                 ON CONFLICT DO NOTHING RETURNING profile_id",
            )
            .bind(quip.id)
            .bind(&quip.mentions)
            .bind(quip.author)
            .fetch_all(&mut *tx)
            .await
            .map_err(internal)?
        };
        tx.commit().await.map_err(internal)?;
        Ok(mentioned)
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

    async fn set_repost(&self, viewer: Uuid, quip: Uuid, reposted: bool) -> Result<(), QuipsError> {
        if reposted {
            sqlx::query(
                "INSERT INTO quip_repost (id, quip_id, profile_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
            )
            .bind(Uuid::now_v7())
            .bind(quip)
            .bind(viewer)
            .execute(&self.pool)
            .await
        } else {
            sqlx::query("DELETE FROM quip_repost WHERE quip_id = $1 AND profile_id = $2")
                .bind(quip)
                .bind(viewer)
                .execute(&self.pool)
                .await
        }
        .map_err(internal)?;
        Ok(())
    }

    async fn set_mute(&self, viewer: Uuid, other: Uuid, muted: bool) -> Result<(), QuipsError> {
        if muted {
            sqlx::query("INSERT INTO quip_mute (profile_id, muted_id) VALUES ($1, $2) ON CONFLICT DO NOTHING")
                .bind(viewer)
                .bind(other)
                .execute(&self.pool)
                .await
        } else {
            sqlx::query("DELETE FROM quip_mute WHERE profile_id = $1 AND muted_id = $2")
                .bind(viewer)
                .bind(other)
                .execute(&self.pool)
                .await
        }
        .map_err(internal)?;
        Ok(())
    }

    async fn set_block(&self, viewer: Uuid, other: Uuid, blocked: bool) -> Result<(), QuipsError> {
        let mut tx = self.pool.begin().await.map_err(internal)?;
        if blocked {
            sqlx::query("INSERT INTO quip_block (profile_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING")
                .bind(viewer)
                .bind(other)
                .execute(&mut *tx)
                .await
                .map_err(internal)?;
            sqlx::query(
                "DELETE FROM quip_follow WHERE (follower_id = $1 AND followed_id = $2) OR (follower_id = $2 AND followed_id = $1)",
            )
            .bind(viewer)
            .bind(other)
            .execute(&mut *tx)
            .await
            .map_err(internal)?;
        } else {
            sqlx::query("DELETE FROM quip_block WHERE profile_id = $1 AND blocked_id = $2")
                .bind(viewer)
                .bind(other)
                .execute(&mut *tx)
                .await
                .map_err(internal)?;
        }
        tx.commit().await.map_err(internal)
    }

    async fn blocked_between(&self, a: Uuid, b: Uuid) -> Result<bool, QuipsError> {
        sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM quip_block WHERE (profile_id = $1 AND blocked_id = $2) OR (profile_id = $2 AND blocked_id = $1))",
        )
        .bind(a)
        .bind(b)
        .fetch_one(&self.pool)
        .await
        .map_err(internal)
    }

    async fn recent_actions(
        &self,
        who: Uuid,
        kind: RateKind,
        seconds: i64,
    ) -> Result<i64, QuipsError> {
        let sql = match kind {
            RateKind::Post => {
                "SELECT count(*) FROM quip WHERE author_id = $1 AND created_at > now() - make_interval(secs => $2)"
            }
            RateKind::Follow => {
                "SELECT count(*) FROM quip_follow WHERE follower_id = $1 AND created_at > now() - make_interval(secs => $2)"
            }
            RateKind::Report => {
                "SELECT count(*) FROM quip_report WHERE reporter_id = $1 AND created_at > now() - make_interval(secs => $2)"
            }
        };
        sqlx::query_scalar(sql)
            .bind(who)
            .bind(seconds as f64)
            .fetch_one(&self.pool)
            .await
            .map_err(internal)
    }

    async fn is_official(&self, who: Uuid) -> Result<bool, QuipsError> {
        sqlx::query_scalar(
            "SELECT COALESCE((SELECT official FROM quip_profile_ext WHERE profile_id = $1), false)",
        )
        .bind(who)
        .fetch_one(&self.pool)
        .await
        .map_err(internal)
    }

    async fn reports(&self, limit: i64) -> Result<Vec<ReportEntry>, QuipsError> {
        #[derive(FromRow)]
        struct Row {
            quip_id: Uuid,
            body: String,
            author_id: Uuid,
            reporter_id: Uuid,
            reason: String,
            created_at: DateTime<Utc>,
            deleted: bool,
        }
        let rows: Vec<Row> = sqlx::query_as(
            "SELECT r.quip_id, q.body, q.author_id, r.reporter_id, r.reason, r.created_at,
                    q.deleted_at IS NOT NULL AS deleted
             FROM quip_report r JOIN quip q ON q.id = r.quip_id
             ORDER BY r.created_at DESC LIMIT $1",
        )
        .bind(limit)
        .fetch_all(&self.pool)
        .await
        .map_err(internal)?;
        let ids: Vec<Uuid> = rows
            .iter()
            .flat_map(|r| [r.author_id, r.reporter_id])
            .collect();
        let people = self.authors(&ids).await?;
        Ok(rows
            .into_iter()
            .filter_map(|r| {
                Some(ReportEntry {
                    quip_id: r.quip_id,
                    body: r.body,
                    author: people.get(&r.author_id)?.clone(),
                    reporter: people.get(&r.reporter_id)?.clone(),
                    reason: r.reason,
                    created_at: r.created_at,
                    deleted: r.deleted,
                })
            })
            .collect())
    }

    async fn report(&self, viewer: Uuid, quip: Uuid, reason: &str) -> Result<(), QuipsError> {
        sqlx::query(
            "INSERT INTO quip_report (quip_id, reporter_id, reason) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        )
        .bind(quip)
        .bind(viewer)
        .bind(reason)
        .execute(&self.pool)
        .await
        .map_err(internal)?;
        Ok(())
    }

    async fn notify(
        &self,
        recipient: Uuid,
        actor: Uuid,
        kind: NotificationKind,
        quip: Option<Uuid>,
    ) -> Result<(), QuipsError> {
        // Likes, reposts and follows tell once, however often they are toggled.
        let once = matches!(
            kind,
            NotificationKind::Like | NotificationKind::Repost | NotificationKind::Follow
        );
        sqlx::query(
            "INSERT INTO quip_notification (id, recipient_id, actor_id, kind, quip_id)
             SELECT $1, $2, $3, $4, $5
             WHERE $2 <> $3
               AND NOT EXISTS (SELECT 1 FROM quip_block b WHERE (b.profile_id = $2 AND b.blocked_id = $3)
                 OR (b.profile_id = $3 AND b.blocked_id = $2))
               AND NOT ($6 AND EXISTS (SELECT 1 FROM quip_notification n
                 WHERE n.recipient_id = $2 AND n.actor_id = $3 AND n.kind = $4 AND n.quip_id IS NOT DISTINCT FROM $5))",
        )
        .bind(Uuid::now_v7())
        .bind(recipient)
        .bind(actor)
        .bind(kind.as_str())
        .bind(quip)
        .bind(once)
        .execute(&self.pool)
        .await
        .map_err(internal)?;
        Ok(())
    }

    async fn notifications(
        &self,
        viewer: Uuid,
        before: Option<Uuid>,
        limit: i64,
    ) -> Result<Vec<Notification>, QuipsError> {
        #[derive(FromRow)]
        struct Row {
            id: Uuid,
            kind: String,
            actor_id: Uuid,
            quip_id: Option<Uuid>,
            read: bool,
            created_at: DateTime<Utc>,
            body: Option<String>,
        }
        let rows: Vec<Row> = sqlx::query_as(&format!(
            "SELECT n.id, n.kind, n.actor_id, n.quip_id, n.read_at IS NOT NULL AS read, n.created_at, q.body
             FROM quip_notification n LEFT JOIN quip q ON q.id = n.quip_id AND q.deleted_at IS NULL
             WHERE n.recipient_id = $1 AND ($2::uuid IS NULL OR n.id < $2)
               AND (n.quip_id IS NULL OR q.id IS NOT NULL) AND {}
             ORDER BY n.id DESC LIMIT $3",
            seen("n.actor_id")
        ))
        .bind(viewer)
        .bind(before)
        .bind(limit)
        .fetch_all(&self.pool)
        .await
        .map_err(internal)?;
        let ids: Vec<Uuid> = rows.iter().map(|r| r.actor_id).collect();
        let people = self.authors(&ids).await?;
        Ok(rows
            .into_iter()
            .filter_map(|r| {
                Some(Notification {
                    id: r.id,
                    kind: notification_kind(&r.kind),
                    actor: people.get(&r.actor_id)?.clone(),
                    quip: r
                        .quip_id
                        .zip(r.body)
                        .map(|(id, body)| NotificationQuip { id, body }),
                    read: r.read,
                    created_at: r.created_at,
                })
            })
            .collect())
    }

    async fn unread_count(&self, viewer: Uuid) -> Result<i64, QuipsError> {
        sqlx::query_scalar(&format!(
            "SELECT count(*) FROM quip_notification n LEFT JOIN quip q ON q.id = n.quip_id AND q.deleted_at IS NULL
             WHERE n.recipient_id = $1 AND n.read_at IS NULL AND (n.quip_id IS NULL OR q.id IS NOT NULL) AND {}",
            seen("n.actor_id")
        ))
        .bind(viewer)
        .fetch_one(&self.pool)
        .await
        .map_err(internal)
    }

    async fn mark_read(&self, viewer: Uuid) -> Result<(), QuipsError> {
        sqlx::query("UPDATE quip_notification SET read_at = now() WHERE recipient_id = $1 AND read_at IS NULL")
            .bind(viewer)
            .execute(&self.pool)
            .await
            .map_err(internal)?;
        Ok(())
    }

    async fn search_people(
        &self,
        viewer: Uuid,
        query: &str,
        limit: i64,
    ) -> Result<Vec<PersonCard>, QuipsError> {
        self.cards(
            "AND (p.handle ILIKE $2 || '%' OR
                 COALESCE(NULLIF(btrim(e.display_name), ''), NULLIF(btrim(CASE WHEN concat_ws(' ', i.first_name, i.last_name) LIKE '%@%' THEN '' ELSE concat_ws(' ', i.first_name, i.last_name) END), ''), p.handle) ILIKE '%' || $2 || '%')
             ORDER BY (p.handle = lower($3)) DESC, p.handle",
            viewer,
            Some(like_escape(query)),
            Some(query.to_string()),
            limit,
        )
        .await
    }

    async fn discover(&self, viewer: Uuid) -> Result<Discover, QuipsError> {
        let since = uuid::Timestamp::from_unix(
            uuid::NoContext,
            (Utc::now() - chrono::Duration::days(7)).timestamp().max(0) as u64,
            0,
        );
        let cutoff = Uuid::new_v7(since);
        let trending: Vec<(String, i64)> = sqlx::query_as(&format!(
            "SELECT h.tag, count(*) AS n FROM quip_hashtag h JOIN quip q ON q.id = h.quip_id
             WHERE h.quip_id >= $1 AND q.deleted_at IS NULL AND {}
             GROUP BY h.tag ORDER BY n DESC, h.tag LIMIT 6",
            not_blocked("q.author_id")
        ))
        .bind(cutoff)
        .bind(viewer)
        .fetch_all(&self.pool)
        .await
        .map_err(internal)?;
        let who_to_follow = self
            .cards(
                "AND p.id <> $1
                 AND NOT EXISTS (SELECT 1 FROM quip_follow f WHERE f.follower_id = $1 AND f.followed_id = p.id)
                 AND NOT EXISTS (SELECT 1 FROM quip_mute m WHERE m.profile_id = $1 AND m.muted_id = p.id)
                 AND EXISTS (SELECT 1 FROM quip q WHERE q.author_id = p.id AND q.deleted_at IS NULL)
                 ORDER BY COALESCE(e.official, false) DESC,
                          (SELECT count(*) FROM quip_follow f WHERE f.followed_id = p.id) DESC, p.created_at DESC",
                viewer,
                None,
                None,
                5,
            )
            .await?;
        Ok(Discover {
            trending: trending
                .into_iter()
                .map(|(tag, count)| TrendingTag { tag, count })
                .collect(),
            who_to_follow,
        })
    }
}

impl PgQuipsRepo {
    /// People by their ids, shown as authors.
    async fn authors(&self, ids: &[Uuid]) -> Result<HashMap<Uuid, QuipAuthor>, QuipsError> {
        let rows: Vec<AuthorRow> = sqlx::query_as(&format!(
            "SELECT {AUTHOR_COLUMNS} {AUTHOR_FROM} WHERE p.id = ANY($1)"
        ))
        .bind(ids)
        .fetch_all(&self.pool)
        .await
        .map_err(internal)?;
        Ok(rows.into_iter().map(|r| (r.id, r.into())).collect())
    }

    /// People as cards. `condition` continues a WHERE (it must start with AND and may
    /// end with an ORDER BY); `$1` is the viewer, `$2` and `$3` the optional texts.
    async fn cards(
        &self,
        condition: &str,
        viewer: Uuid,
        text: Option<String>,
        exact: Option<String>,
        limit: i64,
    ) -> Result<Vec<PersonCard>, QuipsError> {
        #[derive(FromRow)]
        struct Row {
            #[sqlx(flatten)]
            who: AuthorRow,
            bio: String,
            follower_count: i64,
            followed_by_me: bool,
        }
        let rows: Vec<Row> = sqlx::query_as(&format!(
            "SELECT {AUTHOR_COLUMNS}, p.bio,
                 (SELECT count(*) FROM quip_follow f WHERE f.followed_id = p.id) AS follower_count,
                 EXISTS (SELECT 1 FROM quip_follow f WHERE f.follower_id = $1 AND f.followed_id = p.id) AS followed_by_me
             {AUTHOR_FROM}
             WHERE {} {condition} LIMIT $4",
            not_blocked("p.id")
        ))
        .bind(viewer)
        .bind(text)
        .bind(exact)
        .bind(limit)
        .fetch_all(&self.pool)
        .await
        .map_err(internal)?;
        Ok(rows
            .into_iter()
            .map(|r| PersonCard {
                author: r.who.into(),
                bio: r.bio,
                follower_count: r.follower_count,
                followed_by_me: r.followed_by_me,
            })
            .collect())
    }
}
