//! Merging past chats: which chats may be merged, the guarded merge, its undo,
//! and finding related past chats.

use super::*;
use crate::domain::session_merge::{
    MergeScope, MergeableChat, RelatedChat, SessionMerge, SessionMergeRepo, SessionMerges,
};

/// The chats that may be merged, of one owner or among some ids. This is the
/// only statement of the rule: candidates are read through it, and the merge
/// checks both chats through it again after locking them.
async fn mergeable(
    connection: &mut sqlx::PgConnection,
    owner: Option<&str>,
    ids: Option<&[Uuid]>,
) -> Result<Vec<MergeableChat>> {
    let rows = sqlx::query!(
        r#"
        SELECT
            session.id,
            session.owner_id,
            session.name,
            session.bot_id,
            session.harness,
            session.repo_url,
            jsonb_build_array(session.mcp_scope, session.mcp_servers)::text AS "tools!",
            session.task_id,
            agent_session_audience(session.id) AS "audience!",
            session.modified_at,
            (judgement.judged_modified_at IS NULL
                OR judgement.judged_modified_at < session.modified_at) AS "unjudged!"
        FROM agent_session session
        JOIN "User" owner ON owner.id = session.owner_id
        LEFT JOIN agent_session_source source ON source.id = session.source_id
        LEFT JOIN agent_session_merge_judgement judgement
            ON judgement.agent_session_id = session.id
        WHERE ($1::text IS NULL OR session.owner_id = $1)
          AND ($2::uuid[] IS NULL OR session.id = ANY($2))
          AND session.archived_by IS NULL
          -- Idle for a day or more, in the list and in the conversation itself.
          AND session.modified_at <= NOW() - INTERVAL '24 hours'
          AND NOT EXISTS (
              SELECT 1 FROM agent_session_log log
              WHERE log.agent_session_id = session.id
                AND log.created_at > NOW() - INTERVAL '24 hours'
          )
          -- A chat the person opened and sees in their list.
          AND session.source = 'user'
          AND session.visibility = 'listed'
          AND NOT session.list_hidden
          AND NOT session.for_warming
          AND (source.kind IS NULL OR source.kind = 'requested')
          -- Nothing running, waiting or queued.
          AND session.turn_state IS DISTINCT FROM 'starting'
          AND session.turn_state IS DISTINCT FROM 'running'
          AND session.turn_state IS DISTINCT FROM 'blocked'
          AND session.turn_state IS DISTINCT FROM 'stopping'
          AND NOT EXISTS (
              SELECT 1 FROM agent_session_queue queue
              WHERE queue.agent_session_id = session.id
                AND jsonb_array_length(queue.entries) > 0
          )
          -- Not bound to a conversation, and not the built-in assistant's thread.
          AND session.thread_id IS NULL
          AND session.originating_message_id IS NULL
          AND NOT EXISTS (
              SELECT 1 FROM agent_conversation_sessions conversation
              WHERE conversation.session_id = session.id
          )
          AND NOT EXISTS (
              SELECT 1 FROM user_q_thread q_thread WHERE q_thread.session_id = session.id
          )
          -- Not kept in sight by anyone.
          AND NOT EXISTS (
              SELECT 1 FROM favorite
              WHERE favorite.entity_type = 'agent_session'
                AND favorite.entity_id = session.id::text
          )
          AND NOT EXISTS (
              SELECT 1 FROM "Pin" pin WHERE pin."pinnedItemId" = session.id::text
          )
          -- A person who put a chat back wants it on its own.
          AND NOT EXISTS (
              SELECT 1 FROM agent_session_merge undone
              WHERE undone.merged_id = session.id AND undone.undone_at IS NOT NULL
          )
        ORDER BY session.modified_at DESC, session.id DESC
        "#,
        owner,
        ids,
    )
    .fetch_all(connection)
    .await
    .context("read mergeable chats")?;
    Ok(rows
        .into_iter()
        .map(|row| MergeableChat {
            id: AgentSessionId::new_from_uuid(row.id),
            owner_id: row.owner_id,
            name: row.name,
            scope: MergeScope {
                bot_id: BotId::new_from_uuid(row.bot_id),
                harness: row.harness,
                repo_url: row.repo_url,
                tools: row.tools,
                task_id: row.task_id,
                audience: row.audience,
            },
            modified_at: row.modified_at,
            unjudged: row.unjudged,
        })
        .collect())
}

/// End the live merge that put `merged` away, when there is one.
pub(super) async fn end_merge_of(
    transaction: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    merged: AgentSessionId,
) -> Result<()> {
    sqlx::query!(
        "UPDATE agent_session_merge SET undone_at = NOW() WHERE merged_id = $1 AND undone_at IS NULL",
        merged.as_uuid(),
    )
    .execute(&mut **transaction)
    .await
    .context("end a chat merge")?;
    Ok(())
}

impl<B: BotFacts + 'static> PgAgentSessionRepo<B> {
    /// Live merges where `session` is the survivor or the merged chat, oldest
    /// first, each with whether the survivor's agent still has to be given its
    /// summary.
    async fn live_merges(&self, session: AgentSessionId) -> Result<Vec<(SessionMerge, bool)>> {
        let rows = sqlx::query!(
            r#"
            SELECT
                link.id,
                link.survivor_id,
                survivor.name AS survivor_name,
                link.merged_id,
                merged.name AS merged_name,
                merged.created_at AS merged_created_at,
                link.summary,
                link.merged_at,
                -- Once either is shared differently, the notes stay out of the other.
                (link.delivered_at IS NULL
                    AND agent_session_audience(survivor.id) = agent_session_audience(merged.id))
                    AS "waiting!"
            FROM agent_session_merge link
            JOIN agent_session survivor ON survivor.id = link.survivor_id
            JOIN agent_session merged ON merged.id = link.merged_id
            WHERE (link.survivor_id = $1 OR link.merged_id = $1)
              AND link.undone_at IS NULL
            ORDER BY link.merged_at, link.id
            "#,
            session.as_uuid(),
        )
        .fetch_all(&self.pool)
        .await
        .context("read chat merges")?;
        Ok(rows
            .into_iter()
            .map(|row| {
                (
                    SessionMerge {
                        id: row.id,
                        survivor_id: AgentSessionId::new_from_uuid(row.survivor_id),
                        survivor_name: row.survivor_name,
                        merged_id: AgentSessionId::new_from_uuid(row.merged_id),
                        merged_name: row.merged_name,
                        merged_created_at: row.merged_created_at,
                        summary: row.summary,
                        merged_at: row.merged_at,
                    },
                    row.waiting,
                )
            })
            .collect())
    }
}

impl<B: BotFacts + 'static> SessionMergeRepo for PgAgentSessionRepo<B> {
    async fn owners_to_merge(
        &self,
        after: Option<&str>,
        limit: usize,
    ) -> Result<Vec<MacroUserIdStr<'static>>> {
        let owners = sqlx::query_scalar!(
            r#"
            SELECT DISTINCT session.owner_id
            FROM agent_session session
            JOIN "User" owner ON owner.id = session.owner_id
            LEFT JOIN agent_session_merge_judgement judgement
                ON judgement.agent_session_id = session.id
            WHERE session.archived_by IS NULL
              AND session.modified_at <= NOW() - INTERVAL '24 hours'
              AND session.source = 'user'
              AND session.visibility = 'listed'
              AND NOT session.for_warming
              AND (judgement.judged_modified_at IS NULL
                  OR judgement.judged_modified_at < session.modified_at)
              AND ($1::text IS NULL OR session.owner_id > $1)
            ORDER BY session.owner_id
            LIMIT $2
            "#,
            after,
            i64::try_from(limit).unwrap_or(i64::MAX),
        )
        .fetch_all(&self.pool)
        .await
        .context("list people with past chats")?;
        owners
            .into_iter()
            .map(|owner| {
                MacroUserIdStr::try_from(owner)
                    .map_err(|error| anyhow::anyhow!("invalid chat owner: {error}").into())
            })
            .collect()
    }

    async fn mergeable_chats(&self, owner: &MacroUserIdStr<'static>) -> Result<Vec<MergeableChat>> {
        let mut connection = self
            .pool
            .acquire()
            .await
            .context("connect to read mergeable chats")?;
        mergeable(&mut connection, Some(owner.as_ref()), None).await
    }

    async fn claim_judgement(&self, chats: &[MergeableChat]) -> Result<Vec<AgentSessionId>> {
        let ids: Vec<Uuid> = chats.iter().map(|chat| chat.id.as_uuid()).collect();
        let activity: Vec<DateTime<Utc>> = chats.iter().map(|chat| chat.modified_at).collect();
        let claimed = sqlx::query_scalar!(
            r#"
            INSERT INTO agent_session_merge_judgement AS judgement
                (agent_session_id, judged_modified_at)
            SELECT * FROM UNNEST($1::uuid[], $2::timestamptz[])
            ON CONFLICT (agent_session_id) DO UPDATE
            SET judged_modified_at = EXCLUDED.judged_modified_at
            WHERE judgement.judged_modified_at < EXCLUDED.judged_modified_at
            RETURNING agent_session_id
            "#,
            &ids,
            &activity,
        )
        .fetch_all(&self.pool)
        .await
        .context("claim a chat comparison")?;
        Ok(claimed
            .into_iter()
            .map(AgentSessionId::new_from_uuid)
            .collect())
    }

    async fn release_judgement(&self, chats: &[AgentSessionId]) -> Result<()> {
        let ids: Vec<Uuid> = chats.iter().map(|chat| chat.as_uuid()).collect();
        sqlx::query!(
            "DELETE FROM agent_session_merge_judgement WHERE agent_session_id = ANY($1)",
            &ids,
        )
        .execute(&self.pool)
        .await
        .context("release a chat comparison")?;
        Ok(())
    }

    async fn merge(
        &self,
        survivor: AgentSessionId,
        merged: AgentSessionId,
        summary: &str,
    ) -> Result<bool> {
        let ids = [survivor.as_uuid(), merged.as_uuid()];
        let mut transaction = self.pool.begin().await.context("begin chat merge")?;
        // Lock both chats first, so a prompt sent to either one now lands
        // before the check below sees it or waits for the merge.
        sqlx::query_scalar!(
            "SELECT id FROM agent_session WHERE id = ANY($1) ORDER BY id FOR UPDATE",
            &ids,
        )
        .fetch_all(&mut *transaction)
        .await
        .context("lock chats to merge")?;
        let chats = mergeable(&mut transaction, None, Some(&ids)).await?;
        let find = |id| chats.iter().find(|chat| chat.id == id);
        let (Some(into), Some(from)) = (find(survivor), find(merged)) else {
            return Ok(false);
        };
        if into.owner_id != from.owner_id
            || into.scope != from.scope
            || into.modified_at < from.modified_at
            || into.id == from.id
        {
            return Ok(false);
        }
        sqlx::query!(
            r#"
            INSERT INTO agent_session_merge (id, survivor_id, merged_id, summary)
            VALUES ($1, $2, $3, $4)
            "#,
            quewd_uuid::generate_uuid_v7(),
            survivor.as_uuid(),
            merged.as_uuid(),
            summary,
        )
        .execute(&mut *transaction)
        .await
        .context("record a chat merge")?;
        // Its place in the list is its own activity, so an undo puts it back
        // exactly where it was.
        let modified_at = sqlx::query_scalar!(
            r#"
            UPDATE agent_session
            SET archived_by = 'user', archived_at = NOW()
            WHERE id = $1
            RETURNING modified_at
            "#,
            merged.as_uuid(),
        )
        .fetch_one(&mut *transaction)
        .await
        .context("archive a merged chat")?;
        touch_entity_updated(&mut transaction, merged, Some(modified_at)).await?;
        transaction.commit().await.context("commit chat merge")?;
        Ok(true)
    }

    async fn merges(&self, session: AgentSessionId) -> Result<SessionMerges> {
        let mut merges = SessionMerges::default();
        for (merge, _) in self.live_merges(session).await? {
            if merge.merged_id == session {
                merges.merged_into = Some(merge);
            } else {
                merges.merged_in.push(merge);
            }
        }
        Ok(merges)
    }

    async fn undo_merges(&self, survivor: AgentSessionId) -> Result<Vec<AgentSessionId>> {
        let mut transaction = self.pool.begin().await.context("begin chat merge undo")?;
        let merged = sqlx::query_scalar!(
            r#"
            SELECT session.id
            FROM agent_session session
            JOIN agent_session_merge link ON link.merged_id = session.id
            WHERE link.survivor_id = $1 AND link.undone_at IS NULL
            ORDER BY session.id
            FOR UPDATE OF session
            "#,
            survivor.as_uuid(),
        )
        .fetch_all(&mut *transaction)
        .await
        .context("lock merged chats")?;
        let ended = sqlx::query_scalar!(
            r#"
            UPDATE agent_session_merge
            SET undone_at = NOW()
            WHERE survivor_id = $1 AND merged_id = ANY($2) AND undone_at IS NULL
            RETURNING merged_id
            "#,
            survivor.as_uuid(),
            &merged,
        )
        .fetch_all(&mut *transaction)
        .await
        .context("undo chat merges")?;
        let restored = sqlx::query!(
            r#"
            UPDATE agent_session
            SET archived_by = NULL, archived_at = NULL
            WHERE id = ANY($1)
            RETURNING id, modified_at
            "#,
            &ended,
        )
        .fetch_all(&mut *transaction)
        .await
        .context("restore merged chats")?;
        let mut chats = Vec::with_capacity(restored.len());
        for row in restored {
            let id = AgentSessionId::new_from_uuid(row.id);
            touch_entity_updated(&mut transaction, id, Some(row.modified_at)).await?;
            chats.push(id);
        }
        transaction
            .commit()
            .await
            .context("commit chat merge undo")?;
        Ok(chats)
    }

    async fn undelivered(&self, survivor: AgentSessionId) -> Result<Vec<SessionMerge>> {
        Ok(self
            .live_merges(survivor)
            .await?
            .into_iter()
            .filter(|(merge, waiting)| merge.survivor_id == survivor && *waiting)
            .map(|(merge, _)| merge)
            .collect())
    }

    async fn mark_delivered(&self, merges: &[Uuid]) -> Result<()> {
        sqlx::query!(
            "UPDATE agent_session_merge SET delivered_at = NOW() WHERE id = ANY($1) AND delivered_at IS NULL",
            merges,
        )
        .execute(&self.pool)
        .await
        .context("record delivered chat merges")?;
        Ok(())
    }

    async fn related_chats(
        &self,
        session: AgentSessionId,
        caller: &MacroUserIdStr<'_>,
        topic: Option<&str>,
        limit: usize,
    ) -> Result<Vec<RelatedChat>> {
        let rows = sqlx::query!(
            r#"
            WITH active AS (
                -- Any of the topic's words may match; the rank sorts the best first.
                SELECT
                    id,
                    owner_id,
                    agent_session_audience(id) AS audience,
                    replace(
                        plainto_tsquery('english', COALESCE($3, name))::text, '&', '|'
                    )::tsquery AS words
                FROM agent_session
                WHERE id = $1 AND owner_id = $2
            ),
            past AS (
                SELECT
                    session.id,
                    session.name,
                    session.modified_at,
                    session.archived_by IS NOT NULL AS archived,
                    link.summary,
                    to_tsvector('english', session.name || ' ' || COALESCE(link.summary, ''))
                        AS document
                FROM agent_session session
                JOIN active ON session.owner_id = active.owner_id AND session.id <> active.id
                LEFT JOIN agent_session_merge link
                    ON link.merged_id = session.id AND link.undone_at IS NULL
                WHERE session.modified_at <= NOW() - INTERVAL '24 hours'
                  AND session.source = 'user'
                  AND session.visibility = 'listed'
                  AND NOT session.for_warming
            )
            SELECT
                past.id,
                past.name,
                past.modified_at,
                past.archived AS "archived!",
                past.summary AS "summary?"
            FROM past, active
            WHERE past.document @@ active.words
              AND agent_session_audience(past.id) = active.audience
            ORDER BY ts_rank(past.document, active.words) DESC, past.modified_at DESC
            LIMIT $4
            "#,
            session.as_uuid(),
            caller.as_ref(),
            topic,
            i64::try_from(limit).unwrap_or(i64::MAX),
        )
        .fetch_all(&self.pool)
        .await
        .context("find related past chats")?;
        Ok(rows
            .into_iter()
            .map(|row| RelatedChat {
                id: AgentSessionId::new_from_uuid(row.id),
                name: row.name,
                modified_at: row.modified_at,
                archived: row.archived,
                summary: row.summary,
            })
            .collect())
    }
}
