//! Each user's iQ character.

use super::*;
use crate::domain::iq_character::IqCharacterRepo;

impl<B: BotFacts + 'static> IqCharacterRepo for PgAgentSessionRepo<B> {
    async fn user_iq_character(
        &self,
        user: &MacroUserIdStr<'static>,
    ) -> Result<Option<serde_json::Value>> {
        let character = sqlx::query_scalar!(
            r#"
            SELECT "character" AS "character!: serde_json::Value"
            FROM user_iq_character
            WHERE user_id = $1
            "#,
            user.as_ref(),
        )
        .fetch_optional(&self.pool)
        .await
        .context("read user iQ character")?;
        Ok(character)
    }

    async fn set_user_iq_character(
        &self,
        user: &MacroUserIdStr<'static>,
        character: &serde_json::Value,
    ) -> Result<()> {
        sqlx::query!(
            r#"
            INSERT INTO user_iq_character (user_id, "character", modified_at)
            VALUES ($1, $2, NOW())
            ON CONFLICT (user_id) DO UPDATE
            SET "character" = EXCLUDED."character",
                modified_at = NOW()
            "#,
            user.as_ref(),
            character,
        )
        .execute(&self.pool)
        .await
        .context("persist user iQ character")?;
        Ok(())
    }
}
