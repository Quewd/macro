//! Each user's Q thread.

use super::*;
use crate::domain::q_thread::QThreadRepo;

impl<B: BotFacts + 'static> QThreadRepo for PgAgentSessionRepo<B> {
    async fn user_q_thread(
        &self,
        user: &MacroUserIdStr<'static>,
    ) -> Result<Option<AgentSessionId>> {
        let session = sqlx::query_scalar!(
            r#"
            SELECT session_id
            FROM user_q_thread
            WHERE user_id = $1
            "#,
            user.as_ref(),
        )
        .fetch_optional(&self.pool)
        .await
        .context("read user Q thread")?;
        Ok(session.map(AgentSessionId::new_from_uuid))
    }

    async fn set_user_q_thread(
        &self,
        user: &MacroUserIdStr<'static>,
        session: AgentSessionId,
    ) -> Result<()> {
        sqlx::query!(
            r#"
            INSERT INTO user_q_thread (user_id, session_id, modified_at)
            VALUES ($1, $2, NOW())
            ON CONFLICT (user_id) DO UPDATE
            SET session_id = EXCLUDED.session_id,
                modified_at = NOW()
            "#,
            user.as_ref(),
            session.as_uuid(),
        )
        .execute(&self.pool)
        .await
        .context("persist user Q thread")?;
        Ok(())
    }
}
