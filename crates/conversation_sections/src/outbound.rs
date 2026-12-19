//! Postgres storage for [`SectionsRepo`].

use quewd_user_id::user_id::QuewdUserIdStr;
use serde_json::Value;
use sqlx::{PgPool, Row};

use crate::domain::{SectionsError, SectionsRepo, StoredSections};

#[cfg(test)]
mod test;

/// Postgres-backed sections storage.
#[derive(Debug, Clone)]
pub struct PgSectionsRepo {
    pool: PgPool,
}

impl PgSectionsRepo {
    /// Create a repository over `pool`.
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn storage(error: sqlx::Error) -> SectionsError {
    SectionsError::Storage(Box::new(error))
}

impl SectionsRepo for PgSectionsRepo {
    async fn get(
        &self,
        user: &QuewdUserIdStr<'_>,
    ) -> Result<Option<StoredSections>, SectionsError> {
        let row = sqlx::query(
            "SELECT document, version FROM user_conversation_sections WHERE user_id = $1",
        )
        .bind(user.as_ref())
        .fetch_optional(&self.pool)
        .await
        .map_err(storage)?;
        row.map(|row| {
            Ok(StoredSections {
                document: row.try_get::<Value, _>("document").map_err(storage)?,
                version: row.try_get::<i64, _>("version").map_err(storage)?,
            })
        })
        .transpose()
    }

    async fn put(
        &self,
        user: &QuewdUserIdStr<'_>,
        document: &Value,
        base_version: i64,
    ) -> Result<i64, SectionsError> {
        let written = if base_version == 0 {
            sqlx::query(
                "INSERT INTO user_conversation_sections (user_id, document) VALUES ($1, $2) \
                 ON CONFLICT (user_id) DO NOTHING RETURNING version",
            )
            .bind(user.as_ref())
            .bind(document)
            .fetch_optional(&self.pool)
            .await
        } else {
            sqlx::query(
                "UPDATE user_conversation_sections \
                 SET document = $2, version = version + 1, updated_at = now() \
                 WHERE user_id = $1 AND version = $3 RETURNING version",
            )
            .bind(user.as_ref())
            .bind(document)
            .bind(base_version)
            .fetch_optional(&self.pool)
            .await
        }
        .map_err(storage)?;
        match written {
            Some(row) => row.try_get::<i64, _>("version").map_err(storage),
            None => Err(SectionsError::Conflict),
        }
    }
}
