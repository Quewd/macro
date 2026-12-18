//! Link rows in the app's `foreign_entity` table. Upserts on the primary key,
//! which is the deterministic id (derived from `stored_for_id`), so a rerun
//! updates rows and never adds them. One sync = one transaction.

use crate::ids::SOURCE;
use crate::sync::{LinkRow, LinkStore, StoreError};
use async_trait::async_trait;
use sqlx::PgPool;
use uuid::Uuid;

/// Rows stored for users (`stored_for_id`, auth entity `user`).
pub struct PgLinkStore {
    pool: PgPool,
}

impl PgLinkStore {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl LinkStore for PgLinkStore {
    async fn existing(&self, owner: &str) -> Result<Vec<LinkRow>, StoreError> {
        let rows = sqlx::query!(
            "SELECT id, foreign_entity_id, metadata FROM foreign_entity \
             WHERE foreign_entity_source = $1 AND stored_for_id = $2 AND stored_for_auth_entity = 'user'",
            SOURCE,
            owner,
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|_| StoreError)?;
        Ok(rows
            .into_iter()
            .map(|r| LinkRow {
                id: r.id,
                source: SOURCE.into(),
                foreign_id: r.foreign_entity_id,
                owner: owner.to_owned(),
                metadata: r.metadata,
            })
            .collect())
    }

    async fn apply(
        &self,
        owner: &str,
        rows: Vec<LinkRow>,
        remove: Vec<Uuid>,
    ) -> Result<(), StoreError> {
        let mut tx = self.pool.begin().await.map_err(|_| StoreError)?;
        if !rows.is_empty() {
            let ids: Vec<Uuid> = rows.iter().map(|r| r.id).collect();
            let fids: Vec<String> = rows.iter().map(|r| r.foreign_id.clone()).collect();
            let meta: Vec<String> = rows.iter().map(|r| r.metadata.to_string()).collect();
            // The person's own edits (`local`) are always the row's as it is
            // now, never the copy this sync read: an edit or an Undo that
            // lands between the read and this write stands.
            sqlx::query(
                "INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) \
                 SELECT t.id, t.fid, $4, t.meta::jsonb, $5, 'user' FROM UNNEST($1::uuid[], $2::text[], $3::text[]) AS t(id, fid, meta) \
                 ON CONFLICT (id) DO UPDATE SET metadata = CASE \
                   WHEN jsonb_typeof(EXCLUDED.metadata) <> 'object' THEN EXCLUDED.metadata \
                   WHEN jsonb_typeof(foreign_entity.metadata) = 'object' AND foreign_entity.metadata ? 'local' \
                   THEN (EXCLUDED.metadata - 'local') || jsonb_build_object('local', foreign_entity.metadata->'local') \
                   ELSE EXCLUDED.metadata - 'local' END, updated_at = NOW() \
                 WHERE foreign_entity.stored_for_id = EXCLUDED.stored_for_id AND foreign_entity.foreign_entity_source = EXCLUDED.foreign_entity_source",
            )
            .bind(&ids)
            .bind(&fids)
            .bind(&meta)
            .bind(SOURCE)
            .bind(owner)
            .execute(&mut *tx)
            .await
            .map_err(|_| StoreError)?;
        }
        if !remove.is_empty() {
            // Folders made in the app are never dropped by a sync.
            sqlx::query(
                "DELETE FROM foreign_entity WHERE id = ANY($1) AND foreign_entity_source = $2 AND stored_for_id = $3 \
                 AND foreign_entity_id NOT LIKE 'folder:app-%'",
            )
            .bind(&remove)
            .bind(SOURCE)
            .bind(owner)
            .execute(&mut *tx)
            .await
            .map_err(|_| StoreError)?;
        }
        tx.commit().await.map_err(|_| StoreError)
    }
}
