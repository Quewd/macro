//! PostgreSQL implementation of the [`StaffAdminRepo`] port.

#[cfg(test)]
mod test;

use sqlx::PgPool;
use user_quota::CreateUserQuotaRequest;

use crate::domain::models::{
    AdminPaypalSubscription, AdminUser, AiUsageReport, AiUsageSummary, PROFESSIONAL_PERMISSION,
    Page,
};
use crate::domain::ports::StaffAdminRepo;

/// Postgres-backed staff admin repository.
#[derive(Debug, Clone)]
pub struct PgStaffAdminRepo {
    pool: PgPool,
}

impl PgStaffAdminRepo {
    /// Create a repository backed by the provided pool.
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

/// Errors produced by the Postgres staff admin repository.
#[derive(Debug, thiserror::Error)]
pub enum PgStaffAdminRepoErr {
    /// Underlying database error.
    #[error(transparent)]
    Db(#[from] sqlx::Error),
}

/// Escapes `LIKE` wildcards so a search term matches literally.
fn like_pattern(query: &str) -> String {
    let escaped = query
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

impl StaffAdminRepo for PgStaffAdminRepo {
    type Err = PgStaffAdminRepoErr;

    #[tracing::instrument(skip_all, fields(permission = %permission), err)]
    async fn has_permission(&self, user_id: &str, permission: &str) -> Result<bool, Self::Err> {
        let row = sqlx::query!(
            r#"
            SELECT EXISTS (
                SELECT 1
                FROM "RolesOnUsers" ru
                JOIN "RolesOnPermissions" rp ON rp."roleId" = ru."roleId"
                WHERE ru."userId" = $1 AND rp."permissionId" = $2
            ) AS "allowed!"
            "#,
            user_id,
            permission,
        )
        .fetch_one(&self.pool)
        .await?;
        Ok(row.allowed)
    }

    #[tracing::instrument(skip_all, fields(limit = limit, searching = query.is_some()), err)]
    async fn list_users(
        &self,
        query: Option<&str>,
        limit: u32,
    ) -> Result<Page<AdminUser>, Self::Err> {
        let pattern = query.map(like_pattern);
        let rows = sqlx::query!(
            r#"
            WITH page AS (
                -- Count and page first, so the per-person counts below run
                -- for one page of people, not everyone who matches.
                SELECT u.*, COUNT(*) OVER () AS total
                FROM "User" u
                WHERE $1::text IS NULL OR u.email ILIKE $1 OR u.name ILIKE $1
                ORDER BY u."createdAt" DESC NULLS LAST, u.id
                LIMIT $2
            )
            SELECT
                u.id AS "id!",
                u.email AS "email!",
                u.name,
                u."createdAt" AS created_at,
                u."deactivatedAt" AS deactivated_at,
                ls.seen_at AS "last_seen_at?",
                t.name AS "team?",
                tu.team_role::text AS "team_role?",
                COALESCE(
                    (SELECT array_agg(ru."roleId" ORDER BY ru."roleId")
                     FROM "RolesOnUsers" ru WHERE ru."userId" = u.id),
                    '{}'
                ) AS "roles!",
                EXISTS (
                    SELECT 1
                    FROM "RolesOnUsers" ru
                    JOIN "RolesOnPermissions" rp ON rp."roleId" = ru."roleId"
                    WHERE ru."userId" = u.id AND rp."permissionId" = $3
                ) AS "professional!",
                (SELECT COUNT(*) FROM "Document" d
                 WHERE d.owner = u.id AND d."deletedAt" IS NULL) AS "documents!",
                (SELECT COUNT(*) FROM "ChatMessage" cm
                 JOIN "Chat" c ON c.id = cm."chatId"
                 WHERE c."userId" = u.id AND c."deletedAt" IS NULL AND cm.role = 'user')
                    AS "ai_chat_messages!",
                u.total AS "total!"
            FROM page u
            LEFT JOIN user_last_seen ls ON ls.user_id = u.id
            LEFT JOIN team_user tu ON tu.user_id = u.id
            LEFT JOIN team t ON t.id = tu.team_id
            ORDER BY u."createdAt" DESC NULLS LAST, u.id
            "#,
            pattern,
            i64::from(limit),
            PROFESSIONAL_PERMISSION,
        )
        .fetch_all(&self.pool)
        .await?;

        let total = rows.first().map_or(0, |r| r.total);
        let items = rows
            .into_iter()
            .map(|r| AdminUser {
                id: r.id,
                email: r.email,
                name: r.name,
                roles: r.roles,
                team: r.team,
                team_role: r.team_role,
                quota: (!r.professional).then(|| {
                    CreateUserQuotaRequest {
                        documents: r.documents,
                        ai_chat_messages: r.ai_chat_messages,
                    }
                    .into()
                }),
                created_at: r.created_at,
                last_seen_at: r.last_seen_at,
                deactivated_at: r.deactivated_at,
            })
            .collect();
        Ok(Page { items, total })
    }

    #[tracing::instrument(skip_all, fields(days = days, limit = limit), err)]
    async fn ai_usage(&self, days: u32, limit: u32) -> Result<AiUsageReport, Self::Err> {
        let rows = sqlx::query!(
            r#"
            SELECT
                a.user_id AS "user_id!",
                u.email AS "email?",
                COUNT(*) AS "completions!",
                SUM(a.input_tokens + a.cache_read_input_tokens + a.cache_write_input_tokens)::bigint
                    AS "input_tokens!",
                SUM(a.output_tokens)::bigint AS "output_tokens!",
                COALESCE(SUM(a.total), 0)::float8 AS "cost_usd!",
                COUNT(*) FILTER (WHERE a.total IS NULL) AS "unpriced!",
                MAX(a.created_at) AS "last_used_at!",
                COUNT(*) OVER () AS "people!",
                (SUM(COALESCE(SUM(a.total), 0)) OVER ())::float8 AS "total_cost_usd!",
                (SUM(COUNT(*) FILTER (WHERE a.total IS NULL)) OVER ())::bigint AS "total_unpriced!"
            FROM ai_usage a
            LEFT JOIN "User" u ON u.id = a.user_id
            WHERE a.created_at >= now() - make_interval(days => $1)
            GROUP BY a.user_id, u.email
            ORDER BY 6 DESC, a.user_id
            LIMIT $2
            "#,
            i32::try_from(days).unwrap_or(i32::MAX),
            i64::from(limit),
        )
        .fetch_all(&self.pool)
        .await?;

        let (people, cost_usd, unpriced) = rows.first().map_or((0, 0.0, 0), |r| {
            (r.people, r.total_cost_usd, r.total_unpriced)
        });
        let usage = rows
            .into_iter()
            .map(|r| AiUsageSummary {
                user_id: r.user_id,
                email: r.email,
                completions: r.completions,
                input_tokens: r.input_tokens,
                output_tokens: r.output_tokens,
                cost_usd: r.cost_usd,
                unpriced: r.unpriced,
                last_used_at: r.last_used_at,
            })
            .collect();
        Ok(AiUsageReport {
            usage,
            people,
            cost_usd,
            unpriced,
        })
    }

    #[tracing::instrument(skip_all, fields(limit = limit), err)]
    async fn paypal_subscriptions(
        &self,
        limit: u32,
    ) -> Result<Page<AdminPaypalSubscription>, Self::Err> {
        let rows = sqlx::query!(
            r#"
            SELECT
                p.id,
                p.user_id,
                u.email AS "email?",
                p.plan_id,
                p.status,
                p.quantity,
                p.for_team,
                t.name AS "team?",
                p.next_billing_time,
                p.access_until,
                p.created_at,
                p.updated_at,
                COUNT(*) OVER () AS "total!"
            FROM paypal_subscription p
            LEFT JOIN "User" u ON u.id = p.user_id
            LEFT JOIN team t ON t.id = p.team_id
            ORDER BY p.created_at DESC, p.id
            LIMIT $1
            "#,
            i64::from(limit),
        )
        .fetch_all(&self.pool)
        .await?;

        let total = rows.first().map_or(0, |r| r.total);
        let items = rows
            .into_iter()
            .map(|r| AdminPaypalSubscription {
                id: r.id,
                user_id: r.user_id,
                email: r.email,
                plan_id: r.plan_id,
                status: r.status,
                quantity: r.quantity,
                for_team: r.for_team,
                team: r.team,
                next_billing_time: r.next_billing_time,
                access_until: r.access_until,
                created_at: r.created_at,
                updated_at: r.updated_at,
            })
            .collect();
        Ok(Page { items, total })
    }
}
