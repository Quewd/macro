//! PostgreSQL implementation of [`StudioRepo`], on `studio_generation` and
//! `studio_settings`. Every statement filters on the caller's `user_id`.

#[cfg(test)]
mod test;

use chrono::{DateTime, Utc};
use quewd_user_id::user_id::QuewdUserIdStr;
use sqlx::PgPool;

use crate::domain::models::{HistoryQuery, NewStudioGeneration, StudioGeneration, StudioMediaType};
use crate::domain::ports::StudioRepo;

/// PostgreSQL-backed History.
#[derive(Clone)]
pub struct PgStudioRepo {
    pool: PgPool,
}

impl PgStudioRepo {
    /// Create a repository backed by the given connection pool.
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

struct Row {
    id: uuid::Uuid,
    tool: String,
    model: String,
    media_type: String,
    prompt: String,
    aspect_ratio: Option<String>,
    url: String,
    static_file_id: Option<uuid::Uuid>,
    width: Option<i32>,
    height: Option<i32>,
    document_id: Option<String>,
    created_at: DateTime<Utc>,
}

impl From<Row> for StudioGeneration {
    fn from(row: Row) -> Self {
        Self {
            id: row.id,
            tool: row.tool,
            model: row.model,
            // The table's CHECK allows only the three kinds.
            media_type: StudioMediaType::parse(&row.media_type).unwrap_or(StudioMediaType::Image),
            prompt: row.prompt,
            aspect_ratio: row.aspect_ratio,
            url: row.url,
            static_file_id: row.static_file_id,
            width: row.width,
            height: row.height,
            document_id: row.document_id,
            created_at: row.created_at,
        }
    }
}

impl StudioRepo for PgStudioRepo {
    type Err = sqlx::Error;

    #[tracing::instrument(err, skip_all)]
    async fn insert(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        g: &NewStudioGeneration,
    ) -> Result<StudioGeneration, Self::Err> {
        let row = sqlx::query_as!(
            Row,
            r#"
            INSERT INTO studio_generation
                (id, user_id, tool, model, media_type, prompt, aspect_ratio, url,
                 static_file_id, width, height, document_id)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
            RETURNING id, tool, model, media_type, prompt, aspect_ratio, url,
                      static_file_id, width, height, document_id, created_at
            "#,
            g.id,
            user_id.as_ref(),
            g.tool,
            g.model,
            g.media_type.as_str(),
            g.prompt,
            g.aspect_ratio,
            g.url,
            g.static_file_id,
            g.width,
            g.height,
            g.document_id,
        )
        .fetch_one(&self.pool)
        .await?;
        Ok(row.into())
    }

    #[tracing::instrument(err, skip_all)]
    async fn list(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        query: &HistoryQuery,
    ) -> Result<Vec<StudioGeneration>, Self::Err> {
        let rows = sqlx::query_as!(
            Row,
            r#"
            SELECT id, tool, model, media_type, prompt, aspect_ratio, url,
                   static_file_id, width, height, document_id, created_at
            FROM studio_generation
            WHERE user_id = $1
              AND ($2::text IS NULL OR tool = $2)
              -- The cursor stays an index condition: no `IS NULL OR` around it.
              AND (created_at, id) < (
                  COALESCE($3::timestamptz, 'infinity'),
                  COALESCE($4::uuid, 'ffffffff-ffff-ffff-ffff-ffffffffffff')
              )
            ORDER BY created_at DESC, id DESC
            LIMIT $5
            "#,
            user_id.as_ref(),
            query.tool.as_deref(),
            query.before.map(|c| c.created_at),
            query.before.map(|c| c.id),
            i64::from(query.limit) + 1,
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(Into::into).collect())
    }

    #[tracing::instrument(err, skip_all, fields(%id))]
    async fn get(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
    ) -> Result<Option<StudioGeneration>, Self::Err> {
        let row = sqlx::query_as!(
            Row,
            r#"
            SELECT id, tool, model, media_type, prompt, aspect_ratio, url,
                   static_file_id, width, height, document_id, created_at
            FROM studio_generation
            WHERE user_id = $1 AND id = $2
            "#,
            user_id.as_ref(),
            id,
        )
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(Into::into))
    }

    #[tracing::instrument(err, skip_all)]
    async fn set_document(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
        document_id: &str,
    ) -> Result<Option<StudioGeneration>, Self::Err> {
        let row = sqlx::query_as!(
            Row,
            r#"
            UPDATE studio_generation SET document_id = $3
            WHERE user_id = $1 AND id = $2 AND document_id IS NULL
            RETURNING id, tool, model, media_type, prompt, aspect_ratio, url,
                      static_file_id, width, height, document_id, created_at
            "#,
            user_id.as_ref(),
            id,
            document_id,
        )
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(Into::into))
    }

    #[tracing::instrument(err, skip_all)]
    async fn delete(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
    ) -> Result<bool, Self::Err> {
        let result = sqlx::query!(
            "DELETE FROM studio_generation WHERE user_id = $1 AND id = $2",
            user_id.as_ref(),
            id,
        )
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected() > 0)
    }

    #[tracing::instrument(err, skip_all)]
    async fn assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
    ) -> Result<Option<String>, Self::Err> {
        let folder = sqlx::query_scalar!(
            "SELECT assets_folder_id FROM studio_settings WHERE user_id = $1",
            user_id.as_ref(),
        )
        .fetch_optional(&self.pool)
        .await?;
        Ok(folder.flatten())
    }

    #[tracing::instrument(err, skip_all)]
    async fn set_assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        folder_id: &str,
    ) -> Result<String, Self::Err> {
        // The first saved folder wins: a second device that made its own
        // folder at the same moment gets the first one back and uses it.
        let kept = sqlx::query_scalar!(
            r#"
            INSERT INTO studio_settings (user_id, assets_folder_id)
            VALUES ($1, $2)
            ON CONFLICT (user_id) DO UPDATE
            SET assets_folder_id = COALESCE(studio_settings.assets_folder_id, EXCLUDED.assets_folder_id),
                modified_at = now()
            RETURNING assets_folder_id AS "assets_folder_id!"
            "#,
            user_id.as_ref(),
            folder_id,
        )
        .fetch_one(&self.pool)
        .await?;
        Ok(kept)
    }

    #[tracing::instrument(err, skip_all)]
    async fn clear_assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        folder_id: &str,
    ) -> Result<(), Self::Err> {
        sqlx::query!(
            r#"
            UPDATE studio_settings
            SET assets_folder_id = NULL, modified_at = now()
            WHERE user_id = $1 AND assets_folder_id = $2
            "#,
            user_id.as_ref(),
            folder_id,
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }
}
