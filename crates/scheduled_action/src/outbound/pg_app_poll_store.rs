//! Postgres [`AppPollStore`]: who watches which app, from enabled routines'
//! event filters, what each look saw (`app_poll_looks`, `app_poll_items`)
//! and the event id each change was given (`app_poll_events`).

use quewd_user_id::cowlike::CowLike;
use quewd_user_id::user_id::QuewdUserIdStr;
use quewd_uuid::Uuid;
use rootcause::Report;
use sqlx::PgPool;

use crate::domain::app_polling::{AppPollStore, PolledItem, SeenItems};

#[cfg(test)]
mod test;

/// Items not seen for this long are forgotten; one seen again then counts
/// as new.
const FORGET_AFTER_DAYS: i32 = 30;
/// How long a replica holds an app it claimed: under the 5 minute round, so
/// the next round can always claim it again.
const CLAIM_LEASE_SECONDS: f64 = 240.0;

pub struct PgAppPollStore {
    pool: PgPool,
}

impl PgAppPollStore {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

impl AppPollStore for PgAppPollStore {
    async fn watched(&self) -> Result<Vec<(QuewdUserIdStr<'static>, String)>, Report> {
        // App events are a person's own: team-owned routines never take them.
        let rows = sqlx::query!(
            r#"
            SELECT DISTINCT owner, filter->'app'->>'app' AS "app!"
            FROM scheduled_action,
                 jsonb_array_elements(event_filters) AS filter
            WHERE enabled
              AND event_filters IS NOT NULL
              AND jsonb_typeof(event_filters) = 'array'
              AND filter->'app'->>'app' IS NOT NULL
              AND owner LIKE 'macro|%'
            ORDER BY owner, 2
            "#,
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .into_iter()
            .filter_map(|row| {
                QuewdUserIdStr::parse_from_str(&row.owner)
                    .ok()
                    .map(|owner| (owner.into_owned(), row.app))
            })
            .collect())
    }

    async fn claim(&self, owner: &QuewdUserIdStr<'static>, app: &str) -> Result<bool, Report> {
        Ok(sqlx::query_scalar!(
            r#"
            INSERT INTO app_poll_looks (owner, app, claimed_at) VALUES ($1, $2, NOW())
            ON CONFLICT (owner, app) DO UPDATE SET claimed_at = NOW()
            WHERE app_poll_looks.claimed_at < NOW() - make_interval(secs => $3)
            RETURNING 1 AS "one!"
            "#,
            owner.as_ref(),
            app,
            CLAIM_LEASE_SECONDS,
        )
        .fetch_optional(&self.pool)
        .await?
        .is_some())
    }

    async fn seen(
        &self,
        owner: &QuewdUserIdStr<'static>,
        app: &str,
    ) -> Result<Option<SeenItems>, Report> {
        let looked = sqlx::query_scalar!(
            r#"SELECT 1 AS "one!" FROM app_poll_looks
               WHERE owner = $1 AND app = $2 AND looked_at IS NOT NULL"#,
            owner.as_ref(),
            app,
        )
        .fetch_optional(&self.pool)
        .await?;
        if looked.is_none() {
            return Ok(None);
        }
        let rows = sqlx::query!(
            "SELECT item_id, updated_at FROM app_poll_items WHERE owner = $1 AND app = $2",
            owner.as_ref(),
            app,
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(Some(
            rows.into_iter()
                .map(|row| (row.item_id, row.updated_at))
                .collect(),
        ))
    }

    async fn event_id(
        &self,
        owner: &QuewdUserIdStr<'static>,
        app: &str,
        item_id: &str,
        kind: &str,
        version: &str,
    ) -> Result<Uuid, Report> {
        // The insert makes it; a conflict keeps the one made before. The
        // no-op update returns the kept row either way.
        Ok(sqlx::query_scalar!(
            r#"
            INSERT INTO app_poll_events (owner, app, item_id, kind, version, event_id)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (owner, app, item_id, kind, version)
            DO UPDATE SET event_id = app_poll_events.event_id
            RETURNING event_id
            "#,
            owner.as_ref(),
            app,
            item_id,
            kind,
            version,
            quewd_uuid::generate_uuid_v7(),
        )
        .fetch_one(&self.pool)
        .await?)
    }

    async fn purge(&self) -> Result<u64, Report> {
        Ok(sqlx::query!(
            "DELETE FROM app_poll_events WHERE created_at < NOW() - make_interval(days => $1)",
            FORGET_AFTER_DAYS,
        )
        .execute(&self.pool)
        .await?
        .rows_affected())
    }

    async fn record(
        &self,
        owner: &QuewdUserIdStr<'static>,
        app: &str,
        items: &[PolledItem],
    ) -> Result<(), Report> {
        // One row per id: an id twice would fail the whole upsert.
        let mut kept = std::collections::HashSet::new();
        let items: Vec<&PolledItem> = items.iter().filter(|item| kept.insert(&item.id)).collect();
        let ids: Vec<String> = items.iter().map(|item| item.id.clone()).collect();
        let updated: Vec<Option<String>> =
            items.iter().map(|item| item.updated_at.clone()).collect();
        let mut tx = self.pool.begin().await?;
        sqlx::query!(
            r#"
            INSERT INTO app_poll_looks (owner, app, looked_at) VALUES ($1, $2, NOW())
            ON CONFLICT (owner, app) DO UPDATE SET looked_at = NOW()
            "#,
            owner.as_ref(),
            app,
        )
        .execute(&mut *tx)
        .await?;
        sqlx::query!(
            r#"
            INSERT INTO app_poll_items (owner, app, item_id, updated_at)
            SELECT $1, $2, item.id, item.updated_at
            FROM UNNEST($3::text[], $4::text[]) AS item(id, updated_at)
            ON CONFLICT (owner, app, item_id)
            DO UPDATE SET updated_at = EXCLUDED.updated_at, seen_at = NOW()
            "#,
            owner.as_ref(),
            app,
            &ids,
            &updated as &[Option<String>],
        )
        .execute(&mut *tx)
        .await?;
        sqlx::query!(
            r#"
            DELETE FROM app_poll_items
            WHERE owner = $1 AND app = $2
              AND seen_at < NOW() - make_interval(days => $3)
            "#,
            owner.as_ref(),
            app,
            FORGET_AFTER_DAYS,
        )
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(())
    }
}
