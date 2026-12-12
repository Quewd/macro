//! Storage and iCloud adapters for [`crate::domain::icloud`].

use email::domain::inbox_entitlement::InboxConnectionFacts;
use icloud_mail::{IcloudLogin, ImapEndpoint, ImapError};
use quewd_db_client::in_progress_user_link::{
    BeginInboxLinkError, InboxLinkAttempt, begin_inbox_link,
};
use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::{
    icloud::{
        CompletedIcloudGrant, IcloudAuthError, IcloudCheckLimit, IcloudCheckTicket,
        IcloudGrantRepository, IcloudLoginVerifier, StoredIcloudGrant,
    },
    microsoft::token::EncryptedMicrosoftToken,
};

#[cfg(test)]
mod test;

/// Postgres storage of iCloud passwords.
#[derive(Clone)]
pub struct PgIcloudGrants {
    db: PgPool,
}

impl PgIcloudGrants {
    pub fn new(db: PgPool) -> Self {
        Self { db }
    }
}

fn database_error(error: sqlx::Error) -> IcloudAuthError {
    tracing::error!(?error, "iCloud grant storage failed");
    IcloudAuthError::Unavailable
}

#[async_trait::async_trait]
impl IcloudGrantRepository for PgIcloudGrants {
    async fn connection_facts(
        &self,
        owner: Uuid,
        email: &str,
    ) -> Result<InboxConnectionFacts, IcloudAuthError> {
        let facts = sqlx::query!(r#"SELECT
            EXISTS(SELECT 1 FROM "RolesOnUsers" ru JOIN "RolesOnPermissions" rp ON rp."roleId"=ru."roleId" WHERE ru."userId"=u.id AND rp."permissionId"='read:professional_features') AS "professional!",
            (SELECT count(*) FROM email_links l WHERE l.macro_id=u.id OR EXISTS(SELECT 1 FROM macro_user_links a WHERE a.link_id=l.id AND a.primary_macro_id=u.id)) AS "inboxes!",
            EXISTS(SELECT 1 FROM email_links l WHERE l.provider='ICLOUD' AND lower(l.email_address)=$2
                AND (l.macro_id=u.id OR EXISTS(SELECT 1 FROM macro_user_links a WHERE a.link_id=l.id AND a.primary_macro_id=u.id))) AS "reconnecting!"
            FROM "User" u WHERE u.macro_user_id=$1 LIMIT 1"#, owner, email)
            .fetch_optional(&self.db)
            .await
            .map_err(database_error)?
            .ok_or(IcloudAuthError::InvalidAttempt)?;
        Ok(InboxConnectionFacts {
            professional: facts.professional,
            accessible_inboxes: facts.inboxes,
            reconnecting: facts.reconnecting,
        })
    }

    async fn store(
        &self,
        owner: Uuid,
        email: &str,
        attempt: Uuid,
        grant_id: Uuid,
        envelope: &EncryptedMicrosoftToken,
    ) -> Result<(), IcloudAuthError> {
        let mut tx = self.db.begin().await.map_err(database_error)?;
        begin_inbox_link(&mut tx, owner, attempt, InboxLinkAttempt::Icloud { email })
            .await
            .map_err(|error| match error {
                BeginInboxLinkError::TooManyPending { retry_at } => {
                    IcloudAuthError::TooManyAttempts { retry_at }
                }
                BeginInboxLinkError::Database(error) => database_error(error),
            })?;
        let owner = owner.to_string();
        // Serialize this owner's versions of the address so generations stay unique.
        sqlx::query!(
            "SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended($1, 0))",
            format!("icloud:{owner}:{email}")
        )
        .fetch_one(&mut *tx)
        .await
        .map_err(database_error)?;
        sqlx::query!(
            r#"INSERT INTO icloud_app_password_grants
                (grant_id, fusionauth_user_id, email_address, generation, attempt_id,
                 password_ciphertext, encrypted_data_key, nonce, encryption_version, kms_key_id)
            SELECT $1, $2, $3,
                COALESCE((SELECT max(g.generation) FROM icloud_app_password_grants g
                    WHERE g.fusionauth_user_id = $2 AND g.email_address = $3), 0) + 1,
                $4, $5, $6, $7, $8, $9"#,
            grant_id,
            owner,
            email,
            attempt,
            envelope.refresh_token_ciphertext,
            envelope.encrypted_data_key,
            envelope.nonce,
            i32::from(envelope.encryption_version),
            envelope.kms_key_id
        )
        .execute(&mut *tx)
        .await
        .map_err(database_error)?;
        // Versions nothing can use any more: their attempt is gone and no
        // link binds them. After the insert, so generations never repeat.
        sqlx::query!(
            r#"DELETE FROM icloud_app_password_grants g
            WHERE g.fusionauth_user_id = $1 AND g.email_address = $2 AND g.attempt_id IS NULL
                AND NOT EXISTS(SELECT 1 FROM email_links l
                    WHERE l.grant_id = g.grant_id AND l.grant_generation = g.generation)"#,
            owner,
            email
        )
        .execute(&mut *tx)
        .await
        .map_err(database_error)?;
        tx.commit().await.map_err(database_error)
    }

    async fn completed_grant(
        &self,
        attempt: Uuid,
        owner: Uuid,
    ) -> Result<CompletedIcloudGrant, IcloudAuthError> {
        let row = sqlx::query!(
            r#"SELECT g.grant_id, g.generation, g.email_address
            FROM in_progress_user_link p
            JOIN icloud_app_password_grants g ON g.attempt_id = p.id
                AND g.fusionauth_user_id = p.macro_user_id::text AND g.email_address = p.linked_email
            WHERE p.id = $1 AND p.macro_user_id = $2 AND p.email_provider = 'ICLOUD'
                AND p.created_at > now() - interval '24 hours' AND g.revoked_at IS NULL"#,
            attempt,
            owner
        )
        .fetch_optional(&self.db)
        .await
        .map_err(database_error)?
        .ok_or(IcloudAuthError::InvalidAttempt)?;
        Ok(CompletedIcloudGrant {
            grant_id: row.grant_id,
            generation: row.generation,
            owner,
            email: row.email_address,
        })
    }

    async fn active_grant(
        &self,
        link_id: Uuid,
        generation: i64,
        sync_generation: i64,
    ) -> Result<StoredIcloudGrant, IcloudAuthError> {
        let row = sqlx::query!(
            r#"SELECT g.fusionauth_user_id, g.email_address, g.password_ciphertext,
                g.encrypted_data_key, g.nonce, g.encryption_version, g.kms_key_id
            FROM email_links l JOIN icloud_app_password_grants g ON g.grant_id = l.grant_id
                AND g.generation = l.grant_generation AND g.fusionauth_user_id = l.fusionauth_user_id
                AND g.email_address = lower(l.email_address)
            WHERE l.id = $1 AND g.generation = $2 AND l.provider = 'ICLOUD'
                AND l.is_sync_active AND l.sync_generation = $3 AND g.revoked_at IS NULL"#,
            link_id,
            generation,
            sync_generation
        )
        .fetch_optional(&self.db)
        .await
        .map_err(database_error)?
        .ok_or(IcloudAuthError::ReauthorizationRequired)?;
        Ok(StoredIcloudGrant {
            owner: row
                .fusionauth_user_id
                .parse()
                .map_err(|_| IcloudAuthError::ReauthorizationRequired)?,
            email: row.email_address,
            envelope: EncryptedMicrosoftToken {
                refresh_token_ciphertext: row.password_ciphertext,
                encrypted_data_key: row.encrypted_data_key,
                nonce: row.nonce,
                encryption_version: i16::try_from(row.encryption_version)
                    .map_err(|_| IcloudAuthError::ReauthorizationRequired)?,
                kms_key_id: row.kms_key_id,
            },
        })
    }

    async fn revoke(
        &self,
        grant_id: Uuid,
        generation: i64,
        owner: &str,
    ) -> Result<(), IcloudAuthError> {
        sqlx::query!(
            r#"DELETE FROM icloud_app_password_grants g
            WHERE g.grant_id = $1 AND g.generation = $2 AND g.fusionauth_user_id = $3
                AND NOT EXISTS(SELECT 1 FROM email_links l WHERE l.grant_id = g.grant_id
                    AND l.grant_generation = g.generation AND l.is_sync_active)"#,
            grant_id,
            generation,
            owner
        )
        .execute(&self.db)
        .await
        .map_err(database_error)?;
        Ok(())
    }
}

/// Checks logins against iCloud's IMAP server.
pub struct ImapLoginVerifier(pub ImapEndpoint);

#[async_trait::async_trait]
impl IcloudLoginVerifier for ImapLoginVerifier {
    async fn verify(&self, login: &IcloudLogin) -> Result<(), IcloudAuthError> {
        icloud_mail::verify(&self.0, login)
            .await
            .map_err(|error| match error {
                ImapError::Rejected => IcloudAuthError::Rejected,
                ImapError::Unavailable(reason) => {
                    tracing::warn!(reason, "iCloud IMAP login check unavailable");
                    IcloudAuthError::Unavailable
                }
            })
    }
}

/// Password checks one person may have refused in an hour.
pub const ICLOUD_REFUSED_CHECKS_PER_OWNER: u64 = 10;
/// Password checks one network address may have refused in an hour.
pub const ICLOUD_REFUSED_CHECKS_PER_IP: u64 = 30;

/// [`IcloudCheckLimit`] over the shared rate-limit counters.
pub struct RateLimitedIcloudChecks<S>(pub S);

#[async_trait::async_trait]
impl<S: rate_limit::RateLimitService> IcloudCheckLimit for RateLimitedIcloudChecks<S> {
    async fn admit(
        &self,
        owner: Uuid,
        client_ip: &str,
    ) -> Result<IcloudCheckTicket, IcloudAuthError> {
        let hour = std::time::Duration::from_secs(3600);
        let limits = [
            (
                rate_limit::RateLimitKey::builder(&"icloud_check_owner")
                    .append(&owner)
                    .finish(),
                ICLOUD_REFUSED_CHECKS_PER_OWNER,
            ),
            (
                rate_limit::RateLimitKey::builder(&"icloud_check_ip")
                    .append(&client_ip)
                    .finish(),
                ICLOUD_REFUSED_CHECKS_PER_IP,
            ),
        ];
        let mut ticket = IcloudCheckTicket::default();
        for (key, max) in limits {
            let counted = self
                .0
                .check_rate_limit(key, rate_limit::RateLimitConfig::new(max, hour))
                .await;
            let refusal = match counted {
                Ok(Ok(ok)) => {
                    ticket.0.push(ok);
                    continue;
                }
                Ok(Err(exceeded)) => IcloudAuthError::TooManyAttempts {
                    retry_at: chrono::Utc::now()
                        + chrono::Duration::from_std(exceeded.retry_after)
                            .unwrap_or(chrono::Duration::hours(1)),
                },
                // Closed, not open: an unlimited check is what this guards against.
                Err(error) => {
                    tracing::error!(?error, "iCloud check limit unavailable");
                    IcloudAuthError::Unavailable
                }
            };
            self.forgive(ticket).await;
            return Err(refusal);
        }
        Ok(ticket)
    }

    async fn forgive(&self, ticket: IcloudCheckTicket) {
        for ok in ticket.0 {
            if let Err(error) = self.0.rollback_ticket(ok).await {
                tracing::warn!(?error, "could not uncount an iCloud password check");
            }
        }
    }
}
