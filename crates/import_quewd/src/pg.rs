//! Link rows in the app's `foreign_entity` table. Upserts on the primary key,
//! which is the deterministic id, so a rerun updates rows and never adds them.

use crate::ids::SOURCE;
use crate::sync::{LinkRow, LinkStore, StoreError};
use async_trait::async_trait;
use sqlx::{PgPool, Row};
use uuid::Uuid;

/// Rows stored for one user (`stored_for_id`, auth entity `user`).
pub struct PgLinkStore {
    pool: PgPool,
    stored_for_id: String,
}

impl PgLinkStore {
    pub fn new(pool: PgPool, stored_for_id: impl Into<String>) -> Self {
        Self { pool, stored_for_id: stored_for_id.into() }
    }
}

#[async_trait]
impl LinkStore for PgLinkStore {
    async fn existing(&self, owner: &Uuid) -> Result<Vec<LinkRow>, StoreError> {
        let rows = sqlx::query(
            "SELECT id, foreign_entity_id, metadata FROM foreign_entity \
             WHERE foreign_entity_source = $1 AND stored_for_id = $2 AND stored_for_auth_entity = 'user'",
        )
        .bind(SOURCE)
        .bind(&self.stored_for_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|_| StoreError)?;
        Ok(rows.into_iter()
            .map(|r| LinkRow {
                id: r.get("id"),
                source: SOURCE.into(),
                foreign_id: r.get("foreign_entity_id"),
                owner: *owner,
                metadata: r.get("metadata"),
            })
            .collect())
    }

    async fn upsert(&self, row: LinkRow) -> Result<(), StoreError> {
        sqlx::query(
            "INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) \
             VALUES ($1, $2, $3, $4, $5, 'user') \
             ON CONFLICT (id) DO UPDATE SET metadata = EXCLUDED.metadata, updated_at = NOW()",
        )
        .bind(row.id)
        .bind(&row.foreign_id)
        .bind(SOURCE)
        .bind(&row.metadata)
        .bind(&self.stored_for_id)
        .execute(&self.pool)
        .await
        .map(|_| ())
        .map_err(|_| StoreError)
    }

    async fn remove(&self, id: &Uuid) -> Result<(), StoreError> {
        sqlx::query("DELETE FROM foreign_entity WHERE id = $1 AND foreign_entity_source = $2")
            .bind(id)
            .bind(SOURCE)
            .execute(&self.pool)
            .await
            .map(|_| ())
            .map_err(|_| StoreError)
    }
}
