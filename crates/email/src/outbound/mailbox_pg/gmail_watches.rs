use super::*;
use crate::domain::mailbox::gmail_watches::*;
use chrono::{DateTime, Utc};

#[cfg(test)]
mod test;

impl GmailWatchRepository for PgMailboxSync {
    async fn claim_due(
        &self,
        limit: u8,
        schedule: WatchSchedule,
    ) -> Result<Vec<DueGmailInbox>, MailboxError> {
        let rows = sqlx::query!(
            r#"
            WITH due AS (
                SELECT l.id, (w.link_id IS NULL OR w.next_registration_at <= now()) AS register,
                    COALESCE(w.expires_at > now(), false) AS watched
                FROM email_links l
                LEFT JOIN email_gmail_watches w ON w.link_id = l.id
                WHERE l.provider = 'GMAIL' AND l.is_sync_active AND NOT l.needs_reauth
                    AND l.disconnect_requested_at IS NULL AND l.deleting_at IS NULL
                    AND (w.link_id IS NULL OR w.next_poll_at <= now() OR w.next_registration_at <= now())
                ORDER BY w.next_poll_at NULLS FIRST
                LIMIT $1
            ), claimed AS (
                INSERT INTO email_gmail_watches AS w (link_id, next_registration_at, next_poll_at)
                SELECT id, now() + make_interval(secs => $2),
                    now() + make_interval(secs => CASE WHEN watched THEN $3::float8 ELSE $4::float8 END)
                FROM due
                ON CONFLICT (link_id) DO UPDATE SET
                    next_registration_at = CASE WHEN w.next_registration_at <= now()
                        THEN EXCLUDED.next_registration_at ELSE w.next_registration_at END,
                    next_poll_at = EXCLUDED.next_poll_at,
                    updated_at = now()
                -- Another worker may have taken the row since `due` read it.
                WHERE w.next_poll_at <= now() OR w.next_registration_at <= now()
                RETURNING w.link_id
            )
            SELECT due.id AS "link_id!", due.register AS "register!"
            FROM due JOIN claimed ON claimed.link_id = due.id
            "#,
            i64::from(limit),
            f64::from(schedule.retry),
            f64::from(schedule.polls.subscribed),
            f64::from(schedule.polls.unsubscribed),
        )
        .fetch_all(&self.db)
        .await
        .map_err(db_error)?;
        Ok(rows
            .into_iter()
            .map(|row| DueGmailInbox {
                link_id: row.link_id,
                register: row.register,
            })
            .collect())
    }

    async fn registered(
        &self,
        link: Uuid,
        expires_at: DateTime<Utc>,
        schedule: WatchSchedule,
    ) -> Result<(), MailboxError> {
        sqlx::query!(
            r#"UPDATE email_gmail_watches SET expires_at = $2, last_error = NULL,
                next_registration_at = now() + make_interval(secs => $3), updated_at = now()
            WHERE link_id = $1"#,
            link,
            expires_at,
            f64::from(schedule.renewal),
        )
        .execute(&self.db)
        .await
        .map_err(db_error)?;
        Ok(())
    }

    async fn refused(&self, link: Uuid, reason: &str) -> Result<(), MailboxError> {
        sqlx::query!(
            "UPDATE email_gmail_watches SET last_error = $2, updated_at = now() WHERE link_id = $1",
            link,
            reason,
        )
        .execute(&self.db)
        .await
        .map_err(db_error)?;
        Ok(())
    }
}
