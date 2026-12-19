//! PostgreSQL implementation of the [`VoiceVocabularyRepo`] port.

#[cfg(test)]
mod test;

use quewd_user_id::user_id::QuewdUserIdStr;
use sqlx::PgPool;

use crate::domain::models::VoiceVocabulary;
use crate::domain::ports::VoiceVocabularyRepo;

/// PostgreSQL-backed repository, on the `user_voice_vocabulary` table.
#[derive(Clone)]
pub struct PgVoiceVocabularyRepo {
    pool: PgPool,
}

impl PgVoiceVocabularyRepo {
    /// Create a repository backed by the given connection pool.
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

impl VoiceVocabularyRepo for PgVoiceVocabularyRepo {
    type Err = sqlx::Error;

    #[tracing::instrument(err, skip_all)]
    async fn get(
        &self,
        user_id: &QuewdUserIdStr<'_>,
    ) -> Result<Option<Option<VoiceVocabulary>>, Self::Err> {
        let row = sqlx::query!(
            r#"
            SELECT
                u.id AS "user_id!",
                v.dictionary AS "dictionary?",
                v.snippets AS "snippets?"
            FROM "User" u
            LEFT JOIN user_voice_vocabulary v ON v.user_id = u.id
            WHERE u.id = $1
            "#,
            user_id.as_ref(),
        )
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|row| match (row.dictionary, row.snippets) {
            (Some(dictionary), Some(snippets)) => Some(VoiceVocabulary {
                dictionary,
                snippets,
            }),
            _ => None,
        }))
    }

    #[tracing::instrument(err, skip_all)]
    async fn set(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        vocabulary: &VoiceVocabulary,
    ) -> Result<bool, Self::Err> {
        let result = sqlx::query!(
            r#"
            INSERT INTO user_voice_vocabulary (user_id, dictionary, snippets)
            SELECT id, $2, $3 FROM "User" WHERE id = $1
            ON CONFLICT (user_id) DO UPDATE
            SET dictionary = EXCLUDED.dictionary,
                snippets = EXCLUDED.snippets,
                modified_at = now()
            "#,
            user_id.as_ref(),
            vocabulary.dictionary,
            vocabulary.snippets,
        )
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected() > 0)
    }
}
