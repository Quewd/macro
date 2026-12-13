//! Merging past chats: which chats may be merged, the suggestion a person
//! answers, the guarded merge, its undo, and finding related past chats.

use super::*;
use crate::domain::session_merge::{
    LastCheck, MODEL_CALLS_PER_CHAT, MergeScope, MergeSuggestion, MergeableChat, RelatedChat,
    SessionMerge, SessionMergeRepo, SessionMerges,
};

/// The chats that may be merged into `open`, and `open` itself when chats may
/// be merged into it: all of one owner's, or only those among some ids. This is
/// the only statement of the rule: candidates are read through it, and the
/// merge checks both chats through it again after locking them.
async fn mergeable(
    connection: &mut sqlx::PgConnection,
    open: AgentSessionId,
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
            session.created_at,
            session.modified_at
        FROM agent_session session
        JOIN "User" owner ON owner.id = session.owner_id
        LEFT JOIN agent_session_source source ON source.id = session.source_id
        WHERE ($1::text IS NULL OR session.owner_id = $1)
          AND ($2::uuid[] IS NULL OR session.id = ANY($2))
          AND session.archived_by IS NULL
          -- A chat the person opened and sees in their list.
          AND session.source = 'user'
          AND session.visibility = 'listed'
          AND NOT session.list_hidden
          AND NOT session.for_warming
          AND (source.kind IS NULL OR source.kind = 'requested')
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
          -- The chat the person is working in is in use; a past chat is not.
          AND (session.id = $3 OR (
              -- Idle for a day or more, in the list and in the conversation itself.
              session.modified_at <= NOW() - INTERVAL '24 hours'
              AND NOT EXISTS (
                  SELECT 1 FROM agent_session_log log
                  WHERE log.agent_session_id = session.id
                    AND log.created_at > NOW() - INTERVAL '24 hours'
              )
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
                  WHERE undone.undone_at IS NOT NULL
                    AND (undone.merged_id = session.id
                        OR (undone.merged_id = $3 AND undone.survivor_id = session.id))
              )
              -- A no is for good, whichever of the two chats was asked in.
              AND NOT EXISTS (
                  SELECT 1 FROM agent_session_merge_suggestion refused
                  WHERE refused.accepted = FALSE
                    AND ((refused.session_id = $3 AND refused.past_id = session.id)
                        OR (refused.session_id = session.id AND refused.past_id = $3))
              )
          ))
        ORDER BY session.modified_at DESC, session.id DESC
        "#,
        owner,
        ids,
        open.as_uuid(),
    )
    .fetch_all(connection)
    .await
    .context("read mergeable chats")?;
    rows.into_iter()
        .map(|row| {
            Ok(MergeableChat {
                id: AgentSessionId::new_from_uuid(row.id),
                owner_id: chat_owner(row.owner_id)?,
                name: row.name,
                scope: MergeScope {
                    bot_id: BotId::new_from_uuid(row.bot_id),
                    harness: row.harness,
                    repo_url: row.repo_url,
                    tools: row.tools,
                    task_id: row.task_id,
                    audience: row.audience,
                },
                created_at: row.created_at,
                modified_at: row.modified_at,
            })
        })
        .collect()
}

fn chat_owner(owner: String) -> Result<MacroUserIdStr<'static>> {
    MacroUserIdStr::try_from(owner)
        .map_err(|error| anyhow::anyhow!("invalid chat owner: {error}").into())
}

/// `past`, when it may be merged into `open` right now: both may be merged, one
/// person owns both, and they share a scope.
async fn mergeable_past(
    connection: &mut sqlx::PgConnection,
    open: AgentSessionId,
    past: AgentSessionId,
) -> Result<Option<MergeableChat>> {
    let ids = [open.as_uuid(), past.as_uuid()];
    let mut chats = mergeable(connection, open, None, Some(&ids)).await?;
    let mut take = |id| {
        chats
            .iter()
            .position(|chat| chat.id == id)
            .map(|position| chats.swap_remove(position))
    };
    let (Some(into), Some(from)) = (take(open), take(past)) else {
        return Ok(None);
    };
    let allowed = into.owner_id == from.owner_id && into.scope == from.scope;
    Ok(allowed.then_some(from))
}

/// The waiting suggestion in `open`, as stored.
struct WaitingSuggestion {
    id: Uuid,
    past_id: AgentSessionId,
    past_modified_at: DateTime<Utc>,
    summary: String,
}

impl WaitingSuggestion {
    /// The past chat, when the suggestion still holds: it may be merged, and
    /// is as it was when it was compared.
    async fn past(
        &self,
        connection: &mut sqlx::PgConnection,
        open: AgentSessionId,
    ) -> Result<Option<MergeableChat>> {
        Ok(mergeable_past(connection, open, self.past_id)
            .await?
            .filter(|past| past.modified_at == self.past_modified_at))
    }
}

async fn waiting_suggestion(
    connection: &mut sqlx::PgConnection,
    open: AgentSessionId,
) -> Result<Option<WaitingSuggestion>> {
    Ok(sqlx::query!(
        r#"
        SELECT id, past_id, past_modified_at, summary
        FROM agent_session_merge_suggestion
        WHERE session_id = $1 AND accepted IS NULL
        "#,
        open.as_uuid(),
    )
    .fetch_optional(connection)
    .await
    .context("read a merge suggestion")?
    .map(|row| WaitingSuggestion {
        id: row.id,
        past_id: AgentSessionId::new_from_uuid(row.past_id),
        past_modified_at: row.past_modified_at,
        summary: row.summary,
    }))
}

/// Archive `merged` and link it to `survivor`. Only a person's yes gets here,
/// with both chats locked and checked.
async fn merge_into(
    transaction: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    survivor: AgentSessionId,
    merged: AgentSessionId,
    summary: &str,
) -> Result<()> {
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
    .execute(&mut **transaction)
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
    .fetch_one(&mut **transaction)
    .await
    .context("archive a merged chat")?;
    touch_entity_updated(transaction, merged, Some(modified_at)).await?;
    Ok(())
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
    async fn connection(&self) -> Result<sqlx::pool::PoolConnection<sqlx::Postgres>> {
        Ok(self
            .pool
            .acquire()
            .await
            .context("connect to read mergeable chats")?)
    }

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
    async fn open_chat(&self, session: AgentSessionId) -> Result<Option<MergeableChat>> {
        let mut connection = self.connection().await?;
        let mut chats =
            mergeable(&mut connection, session, None, Some(&[session.as_uuid()])).await?;
        Ok(chats.pop())
    }

    async fn past_chats(&self, chat: &MergeableChat) -> Result<Vec<MergeableChat>> {
        let mut connection = self.connection().await?;
        let mut chats =
            mergeable(&mut connection, chat.id, Some(chat.owner_id.as_ref()), None).await?;
        chats.retain(|past| past.id != chat.id && past.scope == chat.scope);
        Ok(chats)
    }

    async fn last_check(&self, session: AgentSessionId) -> Result<Option<LastCheck>> {
        Ok(sqlx::query_as!(
            LastCheck,
            r#"
            SELECT name, prompts, checked_at
            FROM agent_session_merge_check
            WHERE agent_session_id = $1
            "#,
            session.as_uuid(),
        )
        .fetch_optional(&self.pool)
        .await
        .context("read a merge check")?)
    }

    async fn claim_check(
        &self,
        session: AgentSessionId,
        previous: Option<&LastCheck>,
        name: &str,
        prompts: i32,
    ) -> Result<bool> {
        let claimed = sqlx::query!(
            r#"
            INSERT INTO agent_session_merge_check AS checked
                (agent_session_id, name, prompts, checked_at)
            VALUES ($1, $2, $3, NOW())
            ON CONFLICT (agent_session_id) DO UPDATE
            SET name = EXCLUDED.name, prompts = EXCLUDED.prompts, checked_at = NOW()
            WHERE checked.checked_at = $4
            "#,
            session.as_uuid(),
            name,
            prompts,
            previous.map(|check| check.checked_at),
        )
        .execute(&self.pool)
        .await
        .context("claim a merge check")?;
        Ok(claimed.rows_affected() == 1)
    }

    async fn release_check(&self, session: AgentSessionId) -> Result<()> {
        // No prompts seen: the next reply is due. Its model calls still count.
        sqlx::query!(
            "UPDATE agent_session_merge_check SET prompts = 0 WHERE agent_session_id = $1",
            session.as_uuid(),
        )
        .execute(&self.pool)
        .await
        .context("release a merge check")?;
        Ok(())
    }

    async fn spend_model_call(&self, session: AgentSessionId) -> Result<bool> {
        let spent = sqlx::query!(
            r#"
            UPDATE agent_session_merge_check
            SET model_calls = model_calls + 1
            WHERE agent_session_id = $1 AND model_calls < $2
            "#,
            session.as_uuid(),
            MODEL_CALLS_PER_CHAT,
        )
        .execute(&self.pool)
        .await
        .context("count a merge check's model call")?;
        Ok(spent.rows_affected() == 1)
    }

    async fn suggest(
        &self,
        session: AgentSessionId,
        past: &MergeableChat,
        summary: &str,
    ) -> Result<bool> {
        let mut connection = self.connection().await?;
        let unchanged = mergeable_past(&mut connection, session, past.id)
            .await?
            .is_some_and(|now| now.modified_at == past.modified_at);
        if !unchanged {
            return Ok(false);
        }
        let asked = sqlx::query!(
            r#"
            INSERT INTO agent_session_merge_suggestion
                (id, session_id, past_id, past_modified_at, summary)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (session_id) WHERE accepted IS NULL DO NOTHING
            "#,
            quewd_uuid::generate_uuid_v7(),
            session.as_uuid(),
            past.id.as_uuid(),
            past.modified_at,
            summary,
        )
        .execute(&mut *connection)
        .await
        .context("suggest a chat merge")?;
        Ok(asked.rows_affected() == 1)
    }

    async fn suggestion(&self, session: AgentSessionId) -> Result<Option<MergeSuggestion>> {
        let mut connection = self.connection().await?;
        let Some(waiting) = waiting_suggestion(&mut connection, session).await? else {
            return Ok(None);
        };
        Ok(waiting
            .past(&mut connection, session)
            .await?
            .map(|past| MergeSuggestion {
                id: waiting.id,
                owner_id: past.owner_id,
                past_id: past.id,
                past_name: past.name,
                past_created_at: past.created_at,
            }))
    }

    async fn withdraw_stale(&self, chat: AgentSessionId) -> Result<Vec<AgentSessionId>> {
        let mut connection = self.connection().await?;
        let shown_in = sqlx::query_scalar!(
            r#"
            SELECT session_id
            FROM agent_session_merge_suggestion
            WHERE (session_id = $1 OR past_id = $1) AND accepted IS NULL
            "#,
            chat.as_uuid(),
        )
        .fetch_all(&mut *connection)
        .await
        .context("read merge suggestions around a chat")?;
        let mut withdrawn = Vec::new();
        for session in shown_in.into_iter().map(AgentSessionId::new_from_uuid) {
            let Some(waiting) = waiting_suggestion(&mut connection, session).await? else {
                continue;
            };
            if waiting.past(&mut connection, session).await?.is_some() {
                continue;
            }
            sqlx::query!(
                "DELETE FROM agent_session_merge_suggestion WHERE id = $1 AND accepted IS NULL",
                waiting.id,
            )
            .execute(&mut *connection)
            .await
            .context("withdraw a merge suggestion")?;
            withdrawn.push(session);
        }
        Ok(withdrawn)
    }

    async fn accept(
        &self,
        session: AgentSessionId,
        suggestion: Uuid,
    ) -> Result<Option<AgentSessionId>> {
        let mut transaction = self.pool.begin().await.context("begin chat merge")?;
        let Some(waiting) = waiting_suggestion(&mut transaction, session)
            .await?
            .filter(|waiting| waiting.id == suggestion)
        else {
            return Ok(None);
        };
        // Lock both chats first, so a prompt sent to either one now lands
        // before the check below sees it or waits for the merge.
        sqlx::query_scalar!(
            "SELECT id FROM agent_session WHERE id = ANY($1) ORDER BY id FOR UPDATE",
            &[session.as_uuid(), waiting.past_id.as_uuid()],
        )
        .fetch_all(&mut *transaction)
        .await
        .context("lock chats to merge")?;
        if waiting.past(&mut transaction, session).await?.is_none() {
            return Ok(None);
        }
        // One answer counts, however often it is pressed.
        let answered = sqlx::query!(
            r#"
            UPDATE agent_session_merge_suggestion
            SET accepted = TRUE, answered_at = NOW()
            WHERE id = $1 AND accepted IS NULL
            "#,
            suggestion,
        )
        .execute(&mut *transaction)
        .await
        .context("accept a merge suggestion")?;
        if answered.rows_affected() == 0 {
            return Ok(None);
        }
        merge_into(&mut transaction, session, waiting.past_id, &waiting.summary).await?;
        transaction.commit().await.context("commit chat merge")?;
        Ok(Some(waiting.past_id))
    }

    async fn decline(&self, session: AgentSessionId, suggestion: Uuid) -> Result<()> {
        sqlx::query!(
            r#"
            UPDATE agent_session_merge_suggestion
            SET accepted = FALSE, answered_at = NOW()
            WHERE id = $1 AND session_id = $2 AND accepted IS NULL
            "#,
            suggestion,
            session.as_uuid(),
        )
        .execute(&self.pool)
        .await
        .context("decline a merge suggestion")?;
        Ok(())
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
