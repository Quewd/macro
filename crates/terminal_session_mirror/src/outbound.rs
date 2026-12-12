//! Postgres storage of mirrored sessions.

use chrono::{DateTime, Utc};
use quewd_user_id::user_id::MacroUserIdStr;
use sqlx::PgPool;

use crate::domain::models::{
    ComputerName, ComputerSession, MirroredSession, STALE_AFTER_DAYS, SessionSource,
};
use crate::domain::ports::{Limits, MirrorRepo, Replaced};

/// Mirrored sessions in `terminal_session_mirror`.
#[derive(Clone)]
pub struct PgMirrorRepo {
    pool: PgPool,
}

impl PgMirrorRepo {
    /// Storage over this pool.
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

/// Why storage failed.
#[derive(Debug, thiserror::Error)]
pub enum PgMirrorError {
    /// The database failed.
    #[error("database error")]
    Database(#[from] sqlx::Error),
    /// A stored row no longer parses.
    #[error("stored row is invalid")]
    InvalidRow,
}

struct Row {
    computer: String,
    source: String,
    session_id: String,
    title: String,
    project: String,
    cwd: String,
    started_in: String,
    last_activity_at: DateTime<Utc>,
}

impl TryFrom<Row> for ComputerSession {
    type Error = PgMirrorError;
    fn try_from(row: Row) -> Result<Self, Self::Error> {
        Ok(Self {
            computer: row.computer.try_into().map_err(|_| PgMirrorError::InvalidRow)?,
            session: MirroredSession {
                source: row.source.parse::<SessionSource>().map_err(|_| PgMirrorError::InvalidRow)?,
                id: row.session_id.try_into().map_err(|_| PgMirrorError::InvalidRow)?,
                title: row.title,
                project: row.project,
                cwd: row.cwd,
                started_in: row.started_in,
                last_activity_at: row.last_activity_at,
            },
        })
    }
}

impl MirrorRepo for PgMirrorRepo {
    type Err = PgMirrorError;

    #[tracing::instrument(skip_all, fields(sessions = sessions.len()), err)]
    async fn replace(
        &self,
        user_id: &MacroUserIdStr<'_>,
        computer: &ComputerName,
        sessions: &[MirroredSession],
        limits: Limits,
    ) -> Result<Replaced, PgMirrorError> {
        let column = |f: fn(&MirroredSession) -> String| sessions.iter().map(f).collect::<Vec<_>>();
        let sources = column(|s| s.source.to_string());
        let ids = column(|s| s.id.as_str().to_owned());
        let titles = column(|s| s.title.clone());
        let projects = column(|s| s.project.clone());
        let cwds = column(|s| s.cwd.clone());
        let started = column(|s| s.started_in.clone());
        let times: Vec<DateTime<Utc>> = sessions.iter().map(|s| s.last_activity_at).collect();
        let stale_days = i32::try_from(limits.stale_after_days).unwrap_or(i32::MAX);
        let mut tx = self.pool.begin().await?;
        // One replace per person at a time: lists sent together land whole,
        // and the computer cap below can't be raced past.
        sqlx::query!(
            "SELECT pg_advisory_xact_lock(hashtext('terminal_session_mirror:' || $1))",
            user_id.0.as_ref(),
        )
        .fetch_one(&mut *tx)
        .await?;
        sqlx::query!(
            "DELETE FROM terminal_session_mirror WHERE user_id = $1 AND synced_at < now() - make_interval(days => $2)",
            user_id.0.as_ref(),
            stale_days,
        )
        .execute(&mut *tx)
        .await?;
        let others = sqlx::query_scalar!(
            r#"SELECT count(DISTINCT computer) AS "count!" FROM terminal_session_mirror WHERE user_id = $1 AND computer <> $2"#,
            user_id.0.as_ref(),
            computer.as_str(),
        )
        .fetch_one(&mut *tx)
        .await?;
        if others >= i64::from(limits.max_computers) {
            return Ok(Replaced::TooManyComputers);
        }
        sqlx::query!(
            "DELETE FROM terminal_session_mirror WHERE user_id = $1 AND computer = $2",
            user_id.0.as_ref(),
            computer.as_str(),
        )
        .execute(&mut *tx)
        .await?;
        sqlx::query!(
            r#"
            INSERT INTO terminal_session_mirror
                (user_id, computer, source, session_id, title, project, cwd, started_in, last_activity_at)
            SELECT $1, $2, s.source, s.session_id, s.title, s.project, s.cwd, s.started_in, s.last_activity_at
            FROM UNNEST($3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::timestamptz[])
                AS s(source, session_id, title, project, cwd, started_in, last_activity_at)
            "#,
            user_id.0.as_ref(),
            computer.as_str(),
            &sources,
            &ids,
            &titles,
            &projects,
            &cwds,
            &started,
            &times,
        )
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(Replaced::Done)
    }

    #[tracing::instrument(skip_all, err)]
    async fn list(
        &self,
        user_id: &MacroUserIdStr<'_>,
        limit: usize,
    ) -> Result<Vec<ComputerSession>, PgMirrorError> {
        let rows = sqlx::query_as!(
            Row,
            r#"
            SELECT computer, source, session_id, title, project, cwd, started_in, last_activity_at
            FROM terminal_session_mirror
            WHERE user_id = $1 AND synced_at >= now() - make_interval(days => $3)
            ORDER BY last_activity_at DESC
            LIMIT $2
            "#,
            user_id.0.as_ref(),
            i64::try_from(limit).unwrap_or(i64::MAX),
            i32::try_from(STALE_AFTER_DAYS).unwrap_or(i32::MAX),
        )
        .fetch_all(&self.pool)
        .await?;
        rows.into_iter().map(ComputerSession::try_from).collect()
    }
}

#[cfg(test)]
mod test;
