//! Find the turns owed a nudge (see [`crate::domain::nudges`]).
//!
//! Reads the session rows this service owns and, for "has anyone looked",
//! the notification rows the notification service writes in the same
//! database: a turn's settled notification still unseen by someone is what
//! makes it owed.

#[cfg(test)]
mod test;

use std::time::Duration;

use agent_session::domain::error::Result;
use macro_user_id::{cowlike::CowLike, user_id::MacroUserIdStr};
use model_notifications::{AgentSessionNotificationRef, AgentSessionSettledMetadata};
use sqlx::PgPool;

use crate::domain::nudges::{
    NUDGE_MAX_AGE, NUDGE_QUIET_PERIOD, NudgeCandidate, NudgeKind, plan_nudge,
};
use crate::domain::ports::AgentSessionNotifier;

/// How often the sweep looks for owed nudges. A nudge lands between the
/// quiet period and the quiet period plus this.
pub const NUDGE_SWEEP_EVERY: Duration = Duration::from_secs(5 * 60);

/// Most candidates one sweep takes of each kind; the rest wait a sweep.
const SWEEP_LIMIT: i64 = 200;

/// Reads nudge candidates from Postgres.
#[derive(Clone)]
pub struct PgNudgeSource {
    pool: PgPool,
    quiet: Duration,
}

impl PgNudgeSource {
    /// Candidates after the standard quiet period.
    #[must_use]
    pub fn new(pool: PgPool) -> Self {
        Self {
            pool,
            quiet: NUDGE_QUIET_PERIOD,
        }
    }

    /// Candidates after `quiet` instead, for tests.
    #[must_use]
    pub fn with_quiet_period(mut self, quiet: Duration) -> Self {
        self.quiet = quiet;
        self
    }

    /// Send every owed nudge; returns how many were offered. Offering one
    /// twice (another replica, the next sweep before the notice lands) is
    /// harmless: its id is fixed and the store writes an id once.
    pub async fn sweep(&self, notifier: &impl AgentSessionNotifier) -> Result<usize> {
        let mut sent = 0;
        for candidate in self.candidates().await? {
            if let Some(nudge) = plan_nudge(candidate) {
                notifier.notify(nudge).await;
                sent += 1;
            }
        }
        Ok(sent)
    }

    /// Every turn owed a nudge now, of both kinds.
    pub async fn candidates(&self) -> Result<Vec<NudgeCandidate>> {
        let mut found = self.quiet_turns().await?;
        found.extend(self.stalled_turns().await?);
        Ok(found)
    }

    /// Settled turns that did not ask anything, ended at least the quiet
    /// period ago (within the last week), whose session is idle and not
    /// archived, and that someone has still not seen. The session's newest
    /// agent notification must be that turn's: a later question, or the nudge
    /// itself, means there is nothing (more) to say.
    async fn quiet_turns(&self) -> Result<Vec<NudgeCandidate>> {
        let rows = sqlx::query!(
            r#"
            SELECT n.id AS "id!", n.metadata AS "metadata!",
                   array_agg(un.user_id ORDER BY un.user_id) AS "users!"
            FROM agent_session s
            CROSS JOIN LATERAL (
                SELECT id, metadata, notification_event_type, created_at
                FROM notification
                WHERE event_item_type = 'agent_session'
                  AND event_item_id = s.id::text
                  AND notification_event_type IN
                      ('agent_session_settled', 'agent_session_waiting_for_input')
                ORDER BY created_at DESC, id DESC
                LIMIT 1
            ) n
            JOIN user_notification un
              ON un.notification_id = n.id
             AND un.state = 'unseen'
             AND un.seen_at IS NULL
             AND un.deleted_at IS NULL
            WHERE s.turn_state IN ('idle', 'failed')
              AND s.archived_by IS NULL
              AND NOT s.is_archived
              AND s.modified_at > now() - $2::interval
              AND n.notification_event_type = 'agent_session_settled'
              AND COALESCE(n.metadata ->> 'stopReason', '') NOT IN ('nudge', 'stalled')
              AND n.created_at <= LOCALTIMESTAMP - $1::interval
              AND n.created_at > LOCALTIMESTAMP - $2::interval
            GROUP BY n.id, n.metadata
            LIMIT $3
            "#,
            interval(self.quiet),
            interval(NUDGE_MAX_AGE),
            SWEEP_LIMIT,
        )
        .fetch_all(&self.pool)
        .await
        .map_err(storage)?;
        Ok(rows
            .into_iter()
            .filter_map(|row| {
                let (id, metadata, users) = (row.id, row.metadata, row.users);
                let settled: AgentSessionSettledMetadata = serde_json::from_value(metadata)
                    .inspect_err(|error| {
                        tracing::warn!(%error, notification = %id, "unreadable settled notification; not nudging");
                    })
                    .ok()?;
                Some(NudgeCandidate {
                    kind: NudgeKind::Quiet,
                    session: AgentSessionNotificationRef {
                        announcement_message_id: None,
                        ..settled.session
                    },
                    turn: settled.turn,
                    turn_key: id.to_string(),
                    excerpt: settled.excerpt,
                    recipients: users_of(users),
                })
            })
            .collect())
    }

    /// Running turns whose newest log entry is at least the quiet period old
    /// (and under a week). A turn held for a tool approval is `blocked`, and
    /// its owner was already asked, so it is not here.
    async fn stalled_turns(&self) -> Result<Vec<NudgeCandidate>> {
        let rows = sqlx::query!(
            r#"
            SELECT s.id AS "id!", s.name AS "name!", s.bot_id AS "bot_id!",
                   b.name AS "bot_name?", s.owner_id AS "owner!",
                   s.turn_action_id AS "action?", last.created_at AS "last!"
            FROM agent_session s
            LEFT JOIN bots b ON b.id = s.bot_id
            CROSS JOIN LATERAL (
                SELECT created_at
                FROM agent_session_log l
                WHERE l.agent_session_id = s.id
                ORDER BY created_at DESC, id DESC
                LIMIT 1
            ) last
            WHERE s.turn_state IN ('starting', 'running', 'stopping')
              AND s.archived_by IS NULL
              AND NOT s.is_archived
              AND last.created_at <= now() - $1::interval
              AND last.created_at > now() - $2::interval
            LIMIT $3
            "#,
            interval(self.quiet),
            interval(NUDGE_MAX_AGE),
            SWEEP_LIMIT,
        )
        .fetch_all(&self.pool)
        .await
        .map_err(storage)?;
        Ok(rows
            .into_iter()
            .map(|row| {
                let (id, name, bot_id, bot_name, owner, action, last) = (
                    row.id,
                    row.name,
                    row.bot_id,
                    row.bot_name,
                    row.owner,
                    row.action,
                    row.last,
                );
                NudgeCandidate {
                    kind: NudgeKind::Stalled,
                    session: AgentSessionNotificationRef {
                        session_id: id,
                        session_name: name,
                        bot_id,
                        bot_name: bot_name.unwrap_or_else(|| "Your agent".to_owned()),
                        parent: None,
                        channel_id: None,
                        thread_id: None,
                        announcement_message_id: None,
                    },
                    turn: 0,
                    // The turn's action when it has one; otherwise its last
                    // output, which a stalled turn does not move.
                    turn_key: action.map_or_else(|| last.to_rfc3339(), |action| action.to_string()),
                    excerpt: None,
                    recipients: users_of(vec![owner]),
                }
            })
            .collect())
    }
}

fn users_of(users: Vec<String>) -> Vec<MacroUserIdStr<'static>> {
    users
        .into_iter()
        .filter_map(|user| {
            MacroUserIdStr::parse_from_str(&user)
                .ok()
                .map(CowLike::into_owned)
        })
        .collect()
}

fn interval(duration: Duration) -> sqlx::postgres::types::PgInterval {
    sqlx::postgres::types::PgInterval {
        months: 0,
        days: 0,
        microseconds: i64::try_from(duration.as_micros()).unwrap_or(i64::MAX),
    }
}

fn storage(error: sqlx::Error) -> agent_session::domain::error::AgentSessionError {
    rootcause::Report::new(error).into_dynamic().into()
}
