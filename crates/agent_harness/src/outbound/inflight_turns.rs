//! Postgres-backed [`InFlightTurnStore`].

use agent_runtime_protocol::domain::action::AgentActionId;
use agent_session::domain::error::Result;
use sqlx::PgPool;

use crate::domain::inflight_turns::{InFlightRecord, InFlightTurnStore};

/// Records of running thread turns in `agent_inflight_turns`.
#[derive(Clone)]
pub struct PgInFlightTurnStore {
    pool: PgPool,
}

impl PgInFlightTurnStore {
    /// Store over `pool`.
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn decode(value: serde_json::Value) -> Result<InFlightRecord> {
    serde_json::from_value(value)
        .map_err(anyhow::Error::from)
        .map_err(Into::into)
}

#[async_trait::async_trait]
impl InFlightTurnStore for PgInFlightTurnStore {
    async fn put(&self, record: &InFlightRecord) -> Result<()> {
        let entry = serde_json::to_value(&record.entry).map_err(anyhow::Error::from)?;
        let turn = serde_json::to_value(&record.turn).map_err(anyhow::Error::from)?;
        sqlx::query!("INSERT INTO agent_inflight_turns (action_id, session_id, entry, in_flight, resume_attempts, dispatched) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (action_id) DO UPDATE SET entry = $3, in_flight = $4, resume_attempts = $5, dispatched = $6, updated_at = now()", record.action_id.as_uuid(), record.session_id.as_uuid(), entry, turn, record.resume_attempts, record.dispatched)
            .execute(&self.pool).await.map_err(anyhow::Error::from)?;
        Ok(())
    }

    async fn get(&self, action: AgentActionId) -> Result<Option<InFlightRecord>> {
        sqlx::query_scalar!(
            r#"SELECT to_jsonb(j) AS "value!" FROM agent_inflight_turns j WHERE action_id = $1"#,
            action.as_uuid()
        )
        .fetch_optional(&self.pool)
        .await
        .map_err(anyhow::Error::from)?
        .map(decode)
        .transpose()
    }

    async fn delete(&self, action: AgentActionId) -> Result<()> {
        sqlx::query!(
            "DELETE FROM agent_inflight_turns WHERE action_id = $1",
            action.as_uuid()
        )
        .execute(&self.pool)
        .await
        .map_err(anyhow::Error::from)?;
        Ok(())
    }

    async fn stalled(&self, limit: u16) -> Result<Vec<InFlightRecord>> {
        sqlx::query_scalar!(r#"SELECT to_jsonb(j) AS "value!" FROM agent_inflight_turns j WHERE ((dispatched AND updated_at < now() - interval '30 seconds') OR (NOT dispatched AND updated_at < now() - interval '5 minutes')) AND created_at > now() - interval '1 day' ORDER BY updated_at LIMIT $1"#, i64::from(limit))
            .fetch_all(&self.pool).await.map_err(anyhow::Error::from)?.into_iter().map(decode).collect()
    }

    async fn take(&self, action: AgentActionId) -> Result<Option<InFlightRecord>> {
        sqlx::query_scalar!(r#"WITH gone AS (DELETE FROM agent_inflight_turns t WHERE t.action_id = $1 AND NOT EXISTS (SELECT 1 FROM agent_session s JOIN harness_replica r ON r.id = s.manager_replica_id WHERE s.id = t.session_id AND r.draining_at IS NOT NULL AND r.last_heartbeat_at > now() - interval '30 seconds') RETURNING *) SELECT to_jsonb(gone) AS "value!" FROM gone"#, action.as_uuid())
            .fetch_optional(&self.pool).await.map_err(anyhow::Error::from)?.map(decode).transpose()
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use agent_session::domain::model::{AgentSessionId, StoredQueuedAction};
    use quewd_db_migrator::MACRO_DB_MIGRATIONS;
    use uuid::Uuid;

    fn record(session: AgentSessionId) -> InFlightRecord {
        let action_id = AgentActionId::mint();
        InFlightRecord {
            action_id,
            session_id: session,
            entry: StoredQueuedAction {
                action_id,
                action: agent_runtime_protocol::domain::action::AgentAction::prompt("hi"),
                actor: None,
                created_at: chrono::Utc::now(),
                announce: None,
                announced_message_id: None,
                context: None,
                client: None,
                prompter: Default::default(),
            },
            turn: crate::domain::queue::InFlightTurn {
                action_id,
                turn: agent_fold::domain::model::TurnId(0),
                actor: None,
                announce: None,
                announcement_message_id: Some(quewd_uuid::generate_uuid_v7()),
                dispatched_at: chrono::Utc::now(),
                bot_id: None,
                speaks_as_chip: false,
                presented: Vec::new(),
                held_tool_calls: Vec::new(),
            },
            resume_attempts: 0,
            dispatched: true,
        }
    }

    #[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
    async fn a_record_is_stalled_only_when_silent_and_taken_by_exactly_one_replica(
        pool: sqlx::PgPool,
    ) {
        let store = PgInFlightTurnStore::new(pool.clone());
        let session = AgentSessionId::new();
        let record = record(session);
        store.put(&record).await.unwrap();
        assert!(
            store.stalled(10).await.unwrap().is_empty(),
            "alive turns are left alone"
        );
        sqlx::query!("UPDATE agent_inflight_turns SET updated_at = now() - interval '45 seconds'")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(store.stalled(10).await.unwrap().len(), 1);
        // A resume that was never dispatched is given 5 minutes, not 30 s.
        let mut waiting = record.clone();
        waiting.action_id = AgentActionId::mint();
        waiting.dispatched = false;
        store.put(&waiting).await.unwrap();
        sqlx::query!("UPDATE agent_inflight_turns SET updated_at = now() - interval '45 seconds' WHERE action_id = $1", waiting.action_id.as_uuid()).execute(&pool).await.unwrap();
        assert_eq!(store.stalled(10).await.unwrap().len(), 1, "not yet");
        sqlx::query!("UPDATE agent_inflight_turns SET updated_at = now() - interval '6 minutes' WHERE action_id = $1", waiting.action_id.as_uuid()).execute(&pool).await.unwrap();
        assert_eq!(store.stalled(10).await.unwrap().len(), 2, "now stuck");
        store.delete(waiting.action_id).await.unwrap();
        let (a, b) = tokio::join!(store.take(record.action_id), store.take(record.action_id));
        assert_ne!(a.unwrap().is_some(), b.unwrap().is_some(), "one winner");
        assert!(store.get(record.action_id).await.unwrap().is_none());
    }

    #[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
    async fn a_draining_manager_that_still_heartbeats_keeps_its_turn(pool: sqlx::PgPool) {
        let store = PgInFlightTurnStore::new(pool.clone());
        let session = AgentSessionId::new();
        let record = record(session);
        store.put(&record).await.unwrap();
        let replica = Uuid::new_v4();
        sqlx::query!(
            "INSERT INTO harness_replica (id, draining_at) VALUES ($1, now())",
            replica
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query!(
            "INSERT INTO agent_session (id, owner_id, bot_id, model, harness, workspace, manager_replica_id) VALUES ($1, 'macro|dm@example.com', $2, 'test', 'macro-inmem', '/workspace', $3)",
            session.as_uuid(),
            bot_id::MACRO_NEW_BOT_ID.as_uuid(),
            replica
        )
        .execute(&pool)
        .await
        .unwrap();
        assert!(store.take(record.action_id).await.unwrap().is_none());
        sqlx::query!("UPDATE harness_replica SET last_heartbeat_at = now() - interval '5 minutes' WHERE id = $1", replica)
            .execute(&pool)
            .await
            .unwrap();
        assert!(store.take(record.action_id).await.unwrap().is_some());
    }
}
