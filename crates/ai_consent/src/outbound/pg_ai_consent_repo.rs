//! PostgreSQL implementation of the [`AiConsentRepo`] port.

#[cfg(test)]
mod test;

use quewd_user_id::user_id::QuewdUserIdStr;
use sqlx::PgPool;

use crate::domain::models::AiConsent;
use crate::domain::ports::AiConsentRepo;

/// PostgreSQL-backed repository, on the `user_ai_consent` table.
#[derive(Clone)]
pub struct PgAiConsentRepo {
    pool: PgPool,
}

impl PgAiConsentRepo {
    /// Create a repository backed by the given connection pool.
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

impl AiConsentRepo for PgAiConsentRepo {
    type Err = sqlx::Error;

    #[tracing::instrument(err, skip_all)]
    async fn get(&self, user_id: &QuewdUserIdStr<'_>) -> Result<Option<AiConsent>, Self::Err> {
        let row = sqlx::query!(
            r#"
            SELECT
                u.id AS "user_id!",
                c.version AS "version?",
                c.accepted_at AS "accepted_at?"
            FROM "User" u
            LEFT JOIN user_ai_consent c ON c.user_id = u.id
            WHERE u.id = $1
            "#,
            user_id.as_ref(),
        )
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|row| AiConsent {
            version: row.version,
            accepted_at: row.accepted_at,
        }))
    }

    #[tracing::instrument(err, skip_all, fields(version))]
    async fn agree(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        version: i32,
    ) -> Result<Option<AiConsent>, Self::Err> {
        let row = sqlx::query!(
            r#"
            INSERT INTO user_ai_consent (user_id, version)
            SELECT id, $2 FROM "User" WHERE id = $1
            ON CONFLICT (user_id) DO UPDATE
            SET version = EXCLUDED.version,
                accepted_at = now()
            RETURNING version, accepted_at
            "#,
            user_id.as_ref(),
            version,
        )
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|row| AiConsent {
            version: Some(row.version),
            accepted_at: Some(row.accepted_at),
        }))
    }
}
