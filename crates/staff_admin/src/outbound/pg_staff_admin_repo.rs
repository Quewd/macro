//! PostgreSQL implementation of the [`StaffAdminRepo`] port.
//!
//! Roles and permissions come from the `roles_and_permissions` service and
//! free-plan quota from `quewd_db_client::user_quota`, so the admin screen
//! follows the same rules the rest of the app enforces.

#[cfg(test)]
mod test;

use futures::{StreamExt, TryStreamExt, stream};
use quewd_user_id::user_id::MacroUserIdStr;
use roles_and_permissions::{
    domain::{
        model::{PermissionId, UserRolesAndPermissionsError},
        port::UserRolesAndPermissionsService,
        service::UserRolesAndPermissionsServiceImpl,
    },
    outbound::pgpool::MacroDB,
};
use sqlx::PgPool;

use crate::domain::models::{
    AdminPaypalSubscription, AdminUser, AiUsageReport, AiUsageSummary, Page,
};
use crate::domain::ports::StaffAdminRepo;

/// How many people's roles and quota are read at once.
const PER_PERSON_CONCURRENCY: usize = 8;

/// Postgres-backed staff admin repository.
#[derive(Debug, Clone)]
pub struct PgStaffAdminRepo {
    pool: PgPool,
    roles: UserRolesAndPermissionsServiceImpl<MacroDB>,
}

impl PgStaffAdminRepo {
    /// Create a repository backed by the provided pool.
    pub fn new(pool: PgPool) -> Self {
        let roles = UserRolesAndPermissionsServiceImpl::new(MacroDB::new(pool.clone()));
        Self { pool, roles }
    }

    /// A transaction whose statements give up after 10 seconds. Admin lists
    /// read whole tables, so a slow one can never hold the database for long.
    async fn bounded(&self) -> Result<sqlx::Transaction<'static, sqlx::Postgres>, sqlx::Error> {
        let mut tx = self.pool.begin().await?;
        sqlx::query!("SET LOCAL statement_timeout = '10s'")
            .execute(&mut *tx)
            .await?;
        Ok(tx)
    }

    /// Roles, then quota unless the person has professional features. An id
    /// that is not a Quewd user id has neither.
    async fn roles_and_quota(
        &self,
        user_id: &str,
    ) -> Result<(Vec<String>, Option<user_quota::UserQuota>), PgStaffAdminRepoErr> {
        let Ok(id) = MacroUserIdStr::parse_from_str(user_id) else {
            tracing::warn!("admin list skipped roles for an unparseable user id");
            return Ok((Vec::new(), None));
        };
        let mut roles: Vec<String> = self
            .roles
            .get_user_roles(&id)
            .await?
            .iter()
            .map(ToString::to_string)
            .collect();
        roles.sort();
        let permissions = self.roles.get_user_permissions(&id).await?;
        let quota = if permissions.contains(&PermissionId::ReadProfessionalFeatures) {
            None
        } else {
            Some(
                quewd_db_client::user_quota::get_user_quota(&self.pool, &id)
                    .await
                    .map_err(PgStaffAdminRepoErr::Quota)?,
            )
        };
        Ok((roles, quota))
    }
}

/// Errors produced by the Postgres staff admin repository.
#[derive(Debug, thiserror::Error)]
pub enum PgStaffAdminRepoErr {
    /// Underlying database error.
    #[error(transparent)]
    Db(#[from] sqlx::Error),
    /// Roles or permissions could not be read.
    #[error(transparent)]
    Roles(#[from] UserRolesAndPermissionsError),
    /// Quota could not be read.
    #[error("quota lookup failed: {0:#}")]
    Quota(anyhow::Error),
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
        let (Ok(id), Ok(wanted)) = (
            MacroUserIdStr::parse_from_str(user_id),
            permission.parse::<PermissionId>(),
        ) else {
            return Ok(false);
        };
        Ok(self.roles.get_user_permissions(&id).await?.contains(&wanted))
    }

    #[tracing::instrument(skip_all, fields(limit = limit, searching = query.is_some()), err)]
    async fn list_users(
        &self,
        query: Option<&str>,
        limit: u32,
    ) -> Result<Page<AdminUser>, Self::Err> {
        let pattern = query.map(like_pattern);
        let mut tx = self.bounded().await?;
        let rows = sqlx::query!(
            r#"
            WITH page AS (
                -- Count and page first, so roles and quota are read for one
                -- page of people, not everyone who matches.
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
                u.total AS "total!"
            FROM page u
            LEFT JOIN user_last_seen ls ON ls.user_id = u.id
            LEFT JOIN team_user tu ON tu.user_id = u.id
            LEFT JOIN team t ON t.id = tu.team_id
            ORDER BY u."createdAt" DESC NULLS LAST, u.id
            "#,
            pattern,
            i64::from(limit),
        )
        .fetch_all(&mut *tx)
        .await?;
        tx.commit().await?;

        let total = rows.first().map_or(0, |r| r.total);
        let items = stream::iter(rows)
            .map(|r| async move {
                let (roles, quota) = self.roles_and_quota(&r.id).await?;
                Ok::<_, PgStaffAdminRepoErr>(AdminUser {
                    id: r.id,
                    email: r.email,
                    name: r.name,
                    roles,
                    team: r.team,
                    team_role: r.team_role,
                    quota,
                    created_at: r.created_at,
                    last_seen_at: r.last_seen_at,
                    deactivated_at: r.deactivated_at,
                })
            })
            .buffered(PER_PERSON_CONCURRENCY)
            .try_collect()
            .await?;
        Ok(Page { items, total })
    }

    #[tracing::instrument(skip_all, fields(days = days, limit = limit), err)]
    async fn ai_usage(&self, days: u32, limit: u32) -> Result<AiUsageReport, Self::Err> {
        let mut tx = self.bounded().await?;
        let rows = sqlx::query!(
            r#"
            WITH per_person AS (
                -- Sum per person first; emails are read for one page only.
                SELECT
                    a.user_id,
                    COUNT(*) AS completions,
                    SUM(a.input_tokens + a.cache_read_input_tokens + a.cache_write_input_tokens)::bigint
                        AS input_tokens,
                    SUM(a.output_tokens)::bigint AS output_tokens,
                    COALESCE(SUM(a.total), 0)::float8 AS cost_usd,
                    COUNT(*) FILTER (WHERE a.total IS NULL) AS unpriced,
                    MAX(a.created_at) AS last_used_at
                FROM ai_usage a
                WHERE a.created_at >= now() - make_interval(days => $1)
                GROUP BY a.user_id
            ),
            page AS (
                SELECT
                    p.*,
                    COUNT(*) OVER () AS people,
                    SUM(p.cost_usd) OVER () AS total_cost_usd,
                    (SUM(p.unpriced) OVER ())::bigint AS total_unpriced
                FROM per_person p
                ORDER BY p.cost_usd DESC, p.user_id
                LIMIT $2
            )
            SELECT
                page.user_id AS "user_id!",
                u.email AS "email?",
                page.completions AS "completions!",
                page.input_tokens AS "input_tokens!",
                page.output_tokens AS "output_tokens!",
                page.cost_usd AS "cost_usd!",
                page.unpriced AS "unpriced!",
                page.last_used_at AS "last_used_at!",
                page.people AS "people!",
                page.total_cost_usd AS "total_cost_usd!",
                page.total_unpriced AS "total_unpriced!"
            FROM page
            LEFT JOIN "User" u ON u.id = page.user_id
            ORDER BY page.cost_usd DESC, page.user_id
            "#,
            i32::try_from(days).unwrap_or(i32::MAX),
            i64::from(limit),
        )
        .fetch_all(&mut *tx)
        .await?;
        tx.commit().await?;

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
        let mut tx = self.bounded().await?;
        let rows = sqlx::query!(
            r#"
            WITH page AS (
                -- Count and page first; people and teams are read for one page.
                SELECT s.*, COUNT(*) OVER () AS total
                FROM paypal_subscription s
                ORDER BY s.created_at DESC, s.id
                LIMIT $1
            )
            SELECT
                p.id AS "id!",
                p.user_id AS "user_id!",
                u.email AS "email?",
                p.plan_id AS "plan_id!",
                p.status AS "status!",
                p.quantity AS "quantity!",
                p.for_team AS "for_team!",
                t.name AS "team?",
                p.next_billing_time,
                p.access_until,
                p.created_at AS "created_at!",
                p.updated_at AS "updated_at!",
                p.total AS "total!"
            FROM page p
            LEFT JOIN "User" u ON u.id = p.user_id
            LEFT JOIN team t ON t.id = p.team_id
            ORDER BY p.created_at DESC, p.id
            "#,
            i64::from(limit),
        )
        .fetch_all(&mut *tx)
        .await?;
        tx.commit().await?;

        let total = rows.first().map_or(0, |r| r.total);
        let items = rows
            .into_iter()
            .map(|r| AdminPaypalSubscription {
                id: r.id,
                user_id: r.user_id,
                email: r.email,
                plan_id: r.plan_id,
                plan_name: None,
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
