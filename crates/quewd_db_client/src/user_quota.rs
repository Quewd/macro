use quewd_user_id::{lowercased::Lowercase, user_id::QuewdUserId};
use user_quota::{CreateUserQuotaRequest, UserQuota};

#[cfg(test)]
mod test;

/// Retrieves the user quota for a user.
///
/// Documents count user-owned rows only. Bot/team-owned document quota policy
/// remains open (ownership-v2 §11.5); access grants do not imply quota ownership.
#[tracing::instrument(skip(db))]
pub async fn get_user_quota(
    db: &sqlx::PgPool,
    user_id: &QuewdUserId<Lowercase<'_>>,
) -> anyhow::Result<UserQuota> {
    let user_quota: UserQuota = sqlx::query!(
        r#"
        -- Two separate counts: joining messages and documents in one FROM
        -- multiplies them (messages x documents rows for a busy person).
        SELECT
            (
                SELECT COUNT(*)
                FROM "Chat" c
                JOIN "ChatMessage" cm ON cm."chatId" = c.id AND cm.role = 'user'
                WHERE c."userId" = u.id AND c."deletedAt" IS NULL
            ) AS ai_chat_messages,
            (
                SELECT COUNT(*)
                FROM "Document" d
                WHERE d."owner" = u.id AND d."deletedAt" IS NULL
            ) AS documents
        FROM "User" u
        WHERE u.id = $1;
        "#,
        user_id.as_ref()
    )
    .map(|row| {
        CreateUserQuotaRequest {
            documents: row.documents.unwrap_or(0),
            ai_chat_messages: row.ai_chat_messages.unwrap_or(0),
        }
        .into()
    })
    .fetch_one(db)
    .await?;

    Ok(user_quota)
}
