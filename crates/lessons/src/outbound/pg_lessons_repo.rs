use crate::domain::{Lesson, LessonSource, LessonStatus, LessonsError, LessonsRepo, Result};
use chrono::{DateTime, Utc};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

#[cfg(test)]
mod test;

#[derive(Clone)]
pub struct PgLessonsRepo {
    pool: PgPool,
}

impl PgLessonsRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[derive(FromRow)]
struct LessonRow {
    id: Uuid,
    scope: String,
    tried: String,
    went_wrong: String,
    do_instead: String,
    source: String,
    agent: String,
    status: String,
    promoted: bool,
    confirmations: i32,
    contradictions: i32,
    occurrences: i32,
    times_loaded: i32,
    fingerprint: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    last_loaded_at: Option<DateTime<Utc>>,
}

impl TryFrom<LessonRow> for Lesson {
    type Error = LessonsError;

    fn try_from(row: LessonRow) -> Result<Self> {
        let source = LessonSource::parse(&row.source)
            .ok_or_else(|| anyhow::anyhow!("unknown lesson source {}", row.source))?;
        let status = LessonStatus::parse(&row.status)
            .ok_or_else(|| anyhow::anyhow!("unknown lesson status {}", row.status))?;

        Ok(Lesson {
            id: row.id,
            scope: row.scope,
            tried: row.tried,
            went_wrong: row.went_wrong,
            do_instead: row.do_instead,
            source,
            agent: row.agent,
            status,
            promoted: row.promoted,
            confirmations: row.confirmations,
            contradictions: row.contradictions,
            occurrences: row.occurrences,
            times_loaded: row.times_loaded,
            fingerprint: row.fingerprint,
            created_at: row.created_at,
            updated_at: row.updated_at,
            last_loaded_at: row.last_loaded_at,
        })
    }
}

const COLUMNS: &str = "id, scope, tried, went_wrong, do_instead, source, agent, status, promoted, \
    confirmations, contradictions, occurrences, times_loaded, fingerprint, created_at, \
    updated_at, last_loaded_at";

fn db(error: sqlx::Error) -> LessonsError {
    LessonsError::Db(error.into())
}

#[async_trait::async_trait]
impl LessonsRepo for PgLessonsRepo {
    async fn list(&self, user: &str, include_retired: bool) -> Result<Vec<Lesson>> {
        let rows: Vec<LessonRow> = sqlx::query_as(&format!(
            "SELECT {COLUMNS} FROM agent_lesson \
             WHERE user_id = $1 AND ($2 OR status = 'active') \
             ORDER BY updated_at DESC"
        ))
        .bind(user)
        .bind(include_retired)
        .fetch_all(&self.pool)
        .await
        .map_err(db)?;

        rows.into_iter().map(Lesson::try_from).collect()
    }

    async fn get(&self, user: &str, id: Uuid) -> Result<Option<Lesson>> {
        let row: Option<LessonRow> = sqlx::query_as(&format!(
            "SELECT {COLUMNS} FROM agent_lesson WHERE user_id = $1 AND id = $2"
        ))
        .bind(user)
        .bind(id)
        .fetch_optional(&self.pool)
        .await
        .map_err(db)?;

        row.map(Lesson::try_from).transpose()
    }

    async fn find_by_fingerprint(&self, user: &str, fingerprint: &str) -> Result<Option<Lesson>> {
        let row: Option<LessonRow> = sqlx::query_as(&format!(
            "SELECT {COLUMNS} FROM agent_lesson WHERE user_id = $1 AND fingerprint = $2"
        ))
        .bind(user)
        .bind(fingerprint)
        .fetch_optional(&self.pool)
        .await
        .map_err(db)?;

        row.map(Lesson::try_from).transpose()
    }

    async fn save(&self, user: &str, lesson: &Lesson) -> Result<()> {
        sqlx::query(
            "INSERT INTO agent_lesson (id, user_id, scope, tried, went_wrong, do_instead, source, \
                agent, status, promoted, confirmations, contradictions, occurrences, times_loaded, \
                fingerprint, created_at, updated_at, last_loaded_at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) \
             ON CONFLICT (user_id, fingerprint) DO UPDATE SET \
                scope = EXCLUDED.scope, tried = EXCLUDED.tried, went_wrong = EXCLUDED.went_wrong, \
                do_instead = EXCLUDED.do_instead, source = EXCLUDED.source, \
                status = EXCLUDED.status, promoted = EXCLUDED.promoted, \
                confirmations = EXCLUDED.confirmations, contradictions = EXCLUDED.contradictions, \
                occurrences = EXCLUDED.occurrences, updated_at = EXCLUDED.updated_at \
",
        )
        .bind(lesson.id)
        .bind(user)
        .bind(&lesson.scope)
        .bind(&lesson.tried)
        .bind(&lesson.went_wrong)
        .bind(&lesson.do_instead)
        .bind(lesson.source.as_str())
        .bind(&lesson.agent)
        .bind(lesson.status.as_str())
        .bind(lesson.promoted)
        .bind(lesson.confirmations)
        .bind(lesson.contradictions)
        .bind(lesson.occurrences)
        .bind(lesson.times_loaded)
        .bind(&lesson.fingerprint)
        .bind(lesson.created_at)
        .bind(lesson.updated_at)
        .bind(lesson.last_loaded_at)
        .execute(&self.pool)
        .await
        .map_err(db)?;

        Ok(())
    }

    async fn delete(&self, user: &str, id: Uuid) -> Result<bool> {
        let done = sqlx::query("DELETE FROM agent_lesson WHERE user_id = $1 AND id = $2")
            .bind(user)
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(db)?;

        Ok(done.rows_affected() > 0)
    }

    async fn mark_loaded(&self, user: &str, ids: &[Uuid]) -> Result<()> {
        sqlx::query(
            "UPDATE agent_lesson SET times_loaded = times_loaded + 1, last_loaded_at = NOW() \
             WHERE user_id = $1 AND id = ANY($2)",
        )
        .bind(user)
        .bind(ids)
        .execute(&self.pool)
        .await
        .map_err(db)?;

        Ok(())
    }
}
