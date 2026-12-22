//! Postgres storage for source feeds: which are due, which posts they have,
//! and the checks that take a post down when its original goes.
//!
//! Small fixed queries over the source tables (indexed by primary key, the
//! `(source_id, external_id)` key or `next_fetch_at`/`checked_at`).
#![expect(
    clippy::disallowed_methods,
    reason = "runtime queries over new tables; the database tests run each one"
)]

use std::time::Duration;

use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use crate::domain::{
    models::QuipsError,
    sources::{DueSource, FetchedPost, Presence, SourceStore, StoredPost},
};

/// Source feeds in the app's Postgres database.
#[derive(Clone)]
pub struct PgSourceStore {
    pool: PgPool,
}

impl PgSourceStore {
    /// Build the store.
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn internal(error: sqlx::Error) -> QuipsError {
    QuipsError::Internal(Box::new(error))
}

/// Posts are checked again after this many hours.
const CHECK_EVERY_HOURS: i32 = 6;
/// Posts older than this many days are no longer checked.
const CHECK_DAYS: i32 = 30;

impl SourceStore for PgSourceStore {
    async fn claim_due(&self, limit: i64, lease: Duration) -> Result<Vec<DueSource>, QuipsError> {
        #[derive(FromRow)]
        struct Row {
            profile_id: Uuid,
            platform: String,
            feed_ref: String,
            fail_count: i32,
        }
        let rows: Vec<Row> = sqlx::query_as(
            "UPDATE quip_source s SET next_fetch_at = now() + make_interval(secs => $2)
             FROM (SELECT profile_id FROM quip_source
                   WHERE enabled AND next_fetch_at <= now()
                   ORDER BY next_fetch_at LIMIT $1 FOR UPDATE SKIP LOCKED) due
             WHERE s.profile_id = due.profile_id
             RETURNING s.profile_id, s.platform, s.feed_ref, s.fail_count",
        )
        .bind(limit)
        .bind(lease.as_secs_f64())
        .fetch_all(&self.pool)
        .await
        .map_err(internal)?;
        Ok(rows
            .into_iter()
            .map(|r| DueSource {
                profile_id: r.profile_id,
                platform: r.platform,
                feed_ref: r.feed_ref,
                fail_count: r.fail_count,
            })
            .collect())
    }

    async fn known(&self, source: Uuid, external_ids: &[String]) -> Result<Vec<String>, QuipsError> {
        if external_ids.is_empty() {
            return Ok(Vec::new());
        }
        sqlx::query_scalar(
            "SELECT external_id FROM quip_source_item WHERE source_id = $1 AND external_id = ANY($2)",
        )
        .bind(source)
        .bind(external_ids)
        .fetch_all(&self.pool)
        .await
        .map_err(internal)
    }

    async fn insert_post(
        &self,
        source: Uuid,
        quip_id: Uuid,
        body: &str,
        post: &FetchedPost,
    ) -> Result<bool, QuipsError> {
        let mut tx = self.pool.begin().await.map_err(internal)?;
        sqlx::query("INSERT INTO quip (id, author_id, body, created_at) VALUES ($1, $2, $3, $4)")
            .bind(quip_id)
            .bind(source)
            .bind(body)
            .bind(post.published_at)
            .execute(&mut *tx)
            .await
            .map_err(internal)?;
        let stored: Option<Uuid> = sqlx::query_scalar(
            "INSERT INTO quip_source_item (quip_id, source_id, external_id, original_url, title,
                 preview_image_url, published_at, origin_likes, origin_replies, origin_views)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
             ON CONFLICT (source_id, external_id) DO NOTHING RETURNING quip_id",
        )
        .bind(quip_id)
        .bind(source)
        .bind(&post.external_id)
        .bind(&post.url)
        .bind(&post.title)
        .bind(&post.preview_image_url)
        .bind(post.published_at)
        .bind(post.likes)
        .bind(post.replies)
        .bind(post.views)
        .fetch_optional(&mut *tx)
        .await
        .map_err(internal)?;
        if stored.is_none() {
            // Another server stored it first: keep theirs, drop this quip.
            tx.rollback().await.map_err(internal)?;
            return Ok(false);
        }
        tx.commit().await.map_err(internal)?;
        Ok(true)
    }

    async fn refresh_posts(&self, source: Uuid, posts: &[FetchedPost]) -> Result<(), QuipsError> {
        for post in posts {
            sqlx::query(
                "UPDATE quip_source_item SET checked_at = now(),
                     origin_likes = COALESCE($3, origin_likes),
                     origin_replies = COALESCE($4, origin_replies),
                     origin_views = COALESCE($5, origin_views)
                 WHERE source_id = $1 AND external_id = $2",
            )
            .bind(source)
            .bind(&post.external_id)
            .bind(post.likes)
            .bind(post.replies)
            .bind(post.views)
            .execute(&self.pool)
            .await
            .map_err(internal)?;
        }
        Ok(())
    }

    async fn fetched(&self, source: Uuid, next: Duration) -> Result<(), QuipsError> {
        sqlx::query(
            "UPDATE quip_source SET next_fetch_at = now() + make_interval(secs => $2),
                 last_fetched_at = now(), fail_count = 0, last_error = NULL
             WHERE profile_id = $1",
        )
        .bind(source)
        .bind(next.as_secs_f64())
        .execute(&self.pool)
        .await
        .map_err(internal)?;
        Ok(())
    }

    async fn failed(&self, source: Uuid, error: &str, next: Duration) -> Result<(), QuipsError> {
        sqlx::query(
            "UPDATE quip_source SET next_fetch_at = now() + make_interval(secs => $3),
                 fail_count = fail_count + 1, last_error = $2
             WHERE profile_id = $1",
        )
        .bind(source)
        .bind(error)
        .bind(next.as_secs_f64())
        .execute(&self.pool)
        .await
        .map_err(internal)?;
        Ok(())
    }

    async fn posts_to_check(&self, limit: i64) -> Result<Vec<StoredPost>, QuipsError> {
        #[derive(FromRow)]
        struct Row {
            quip_id: Uuid,
            platform: String,
            external_id: String,
            original_url: String,
        }
        let rows: Vec<Row> = sqlx::query_as(
            "SELECT i.quip_id, s.platform, i.external_id, i.original_url
             FROM quip_source_item i
             JOIN quip q ON q.id = i.quip_id AND q.deleted_at IS NULL
             JOIN quip_source s ON s.profile_id = i.source_id AND s.enabled
             WHERE i.checked_at < now() - make_interval(hours => $2)
               AND i.published_at > now() - make_interval(days => $3)
             ORDER BY i.checked_at LIMIT $1",
        )
        .bind(limit)
        .bind(CHECK_EVERY_HOURS)
        .bind(CHECK_DAYS)
        .fetch_all(&self.pool)
        .await
        .map_err(internal)?;
        Ok(rows
            .into_iter()
            .map(|r| StoredPost {
                quip_id: r.quip_id,
                platform: r.platform,
                external_id: r.external_id,
                url: r.original_url,
            })
            .collect())
    }

    async fn checked(&self, quip_id: Uuid, presence: Presence) -> Result<(), QuipsError> {
        let mut tx = self.pool.begin().await.map_err(internal)?;
        sqlx::query("UPDATE quip_source_item SET checked_at = now() WHERE quip_id = $1")
            .bind(quip_id)
            .execute(&mut *tx)
            .await
            .map_err(internal)?;
        if presence == Presence::Gone {
            sqlx::query("UPDATE quip SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL")
                .bind(quip_id)
                .execute(&mut *tx)
                .await
                .map_err(internal)?;
        }
        tx.commit().await.map_err(internal)
    }
}
