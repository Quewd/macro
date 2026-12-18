//! Connects an iCloud Mail inbox with an app-specific password.
//!
//! Connecting checks the password with iCloud before anything is stored, keeps
//! it only as KMS-envelope ciphertext, and starts an inbox connect attempt the
//! email service turns into an inbox. Services that read the mailbox ask for
//! the password of one exact link, grant version and sync generation.

use std::sync::Arc;

use chrono::{DateTime, Utc};
use icloud_mail::IcloudLogin;
use uuid::Uuid;

use crate::domain::microsoft::token::{
    EncryptedMicrosoftToken, MicrosoftRefreshToken, MicrosoftTokenCipher,
};
use email::domain::inbox_entitlement::InboxConnectionFacts;

#[cfg(test)]
mod test;

/// Why connecting or reading an iCloud inbox failed.
#[derive(Debug, thiserror::Error)]
pub enum IcloudAuthError {
    /// New iCloud connections are switched off for this deployment.
    #[error("iCloud Mail connections are not available")]
    NotConfigured,
    /// The address or password cannot be an iCloud login.
    #[error("enter your iCloud Mail address and an app-specific password")]
    InvalidLogin,
    /// iCloud refused the address and password.
    #[error("iCloud Mail refused that address and app-specific password")]
    Rejected,
    /// Another inbox needs a professional subscription.
    #[error("a professional subscription is required to link an additional inbox")]
    PaymentRequired,
    /// Too many connect attempts are pending.
    #[error("too many inbox connect attempts")]
    TooManyAttempts {
        /// When a new attempt can start.
        retry_at: DateTime<Utc>,
    },
    /// The attempt is not this owner's, expired, or was already used.
    #[error("this iCloud connect attempt has expired or was already used")]
    InvalidAttempt,
    /// The link no longer holds a usable password; the user reconnects.
    #[error("iCloud Mail needs reconnecting")]
    ReauthorizationRequired,
    /// iCloud, KMS or the database could not be reached; retrying may work.
    #[error("iCloud Mail is temporarily unavailable")]
    Unavailable,
}

/// The grant a finished attempt stored, for the email service to bind.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct CompletedIcloudGrant {
    pub grant_id: Uuid,
    pub generation: i64,
    pub owner: Uuid,
    pub email: String,
}

/// One stored password version, still encrypted.
pub struct StoredIcloudGrant {
    pub owner: Uuid,
    pub email: String,
    pub envelope: EncryptedMicrosoftToken,
}

/// Storage of iCloud passwords and their connect attempts.
#[cfg_attr(test, mockall::automock)]
#[async_trait::async_trait]
pub trait IcloudGrantRepository: Send + Sync {
    /// The owner's inbox entitlement; reconnecting when an iCloud inbox for
    /// this address is already theirs.
    async fn connection_facts(
        &self,
        owner: Uuid,
        email: &str,
    ) -> Result<InboxConnectionFacts, IcloudAuthError>;
    /// Starts connect attempt `attempt` for the verified address and stores
    /// the next password version against it, in one transaction.
    async fn store(
        &self,
        owner: Uuid,
        email: &str,
        attempt: Uuid,
        grant_id: Uuid,
        envelope: &EncryptedMicrosoftToken,
    ) -> Result<(), IcloudAuthError>;
    /// The grant attempt `attempt` stored, when it is `owner`'s and unused.
    async fn completed_grant(
        &self,
        attempt: Uuid,
        owner: Uuid,
    ) -> Result<CompletedIcloudGrant, IcloudAuthError>;
    /// The password version an active iCloud link binds, at this exact
    /// grant and sync generation.
    async fn active_grant(
        &self,
        link_id: Uuid,
        generation: i64,
        sync_generation: i64,
    ) -> Result<StoredIcloudGrant, IcloudAuthError>;
    /// Deletes one password version unless an active link still binds it.
    async fn revoke(
        &self,
        grant_id: Uuid,
        generation: i64,
        owner: &str,
    ) -> Result<(), IcloudAuthError>;
}

/// Checks an address and password with iCloud.
#[cfg_attr(test, mockall::automock)]
#[async_trait::async_trait]
pub trait IcloudLoginVerifier: Send + Sync {
    async fn verify(&self, login: &IcloudLogin) -> Result<(), IcloudAuthError>;
}

/// One counted password check; the limit forgets it if iCloud accepts it.
#[derive(Default)]
pub struct IcloudCheckTicket(pub Vec<rate_limit::domain::models::RateLimitOk>);

/// Caps the password checks iCloud refuses, per person and per network
/// address, so the connect form cannot be used to test stolen passwords.
#[async_trait::async_trait]
pub trait IcloudCheckLimit: Send + Sync {
    /// Counts one check, or refuses it with when the next one may start.
    async fn admit(
        &self,
        owner: Uuid,
        client_ip: &str,
    ) -> Result<IcloudCheckTicket, IcloudAuthError>;
    /// A check that did not fail on the password stops counting.
    async fn forgive(&self, ticket: IcloudCheckTicket);
}

/// The iCloud connection operations, as the API calls them. `async_trait`
/// because handlers hold it as `Arc<dyn IcloudAuth>`.
#[async_trait::async_trait]
pub trait IcloudAuth: Send + Sync {
    /// Whether new iCloud connections are offered.
    fn connections_enabled(&self) -> bool;
    /// Verifies and stores the password; answers the connect attempt the
    /// email service turns into an inbox.
    async fn connect(
        &self,
        owner: Uuid,
        client_ip: &str,
        address: &str,
        password: &str,
    ) -> Result<Uuid, IcloudAuthError>;
    /// The grant a connect attempt stored.
    async fn completed_grant(
        &self,
        attempt: Uuid,
        owner: Uuid,
    ) -> Result<CompletedIcloudGrant, IcloudAuthError>;
    /// The login of one active link's exact grant version.
    async fn login(
        &self,
        link_id: Uuid,
        generation: i64,
        sync_generation: i64,
    ) -> Result<IcloudLogin, IcloudAuthError>;
    /// Deletes a released password version.
    async fn revoke(
        &self,
        grant_id: Uuid,
        generation: i64,
        owner: &str,
    ) -> Result<(), IcloudAuthError>;
}

/// [`IcloudAuth`] over its storage, iCloud and the password cipher.
pub struct IcloudAuthService<R, V> {
    connections_enabled: bool,
    repo: R,
    verifier: V,
    cipher: Arc<dyn MicrosoftTokenCipher>,
    checks: Arc<dyn IcloudCheckLimit>,
}

impl<R, V> IcloudAuthService<R, V> {
    pub fn new(
        repo: R,
        verifier: V,
        cipher: Arc<dyn MicrosoftTokenCipher>,
        checks: Arc<dyn IcloudCheckLimit>,
        connections_enabled: bool,
    ) -> Self {
        Self {
            connections_enabled,
            repo,
            verifier,
            cipher,
            checks,
        }
    }
}

#[async_trait::async_trait]
impl<R: IcloudGrantRepository, V: IcloudLoginVerifier> IcloudAuth for IcloudAuthService<R, V> {
    fn connections_enabled(&self) -> bool {
        self.connections_enabled
    }

    async fn connect(
        &self,
        owner: Uuid,
        client_ip: &str,
        address: &str,
        password: &str,
    ) -> Result<Uuid, IcloudAuthError> {
        let login =
            IcloudLogin::new(address, password).map_err(|_| IcloudAuthError::InvalidLogin)?;
        let facts = self.repo.connection_facts(owner, &login.address).await?;
        if !facts.reconnecting && !self.connections_enabled {
            return Err(IcloudAuthError::NotConfigured);
        }
        if !facts.permits_connection() {
            return Err(IcloudAuthError::PaymentRequired);
        }
        // Only a password iCloud refuses keeps counting against the limit.
        let ticket = self.checks.admit(owner, client_ip).await?;
        let checked = self.verifier.verify(&login).await;
        if !matches!(checked, Err(IcloudAuthError::Rejected)) {
            self.checks.forgive(ticket).await;
        }
        // Nothing is stored for a password iCloud refuses.
        checked?;
        let envelope = self
            .cipher
            .encrypt(
                &owner.to_string(),
                &login.address,
                MicrosoftRefreshToken::new(login.password.expose().to_owned()),
            )
            .await
            .map_err(|error| {
                tracing::error!(?error, "iCloud password encryption failed");
                IcloudAuthError::Unavailable
            })?;
        let attempt = quewd_uuid::generate_uuid_v7();
        self.repo
            .store(
                owner,
                &login.address,
                attempt,
                quewd_uuid::generate_uuid_v7(),
                &envelope,
            )
            .await?;
        Ok(attempt)
    }

    async fn completed_grant(
        &self,
        attempt: Uuid,
        owner: Uuid,
    ) -> Result<CompletedIcloudGrant, IcloudAuthError> {
        let grant = self.repo.completed_grant(attempt, owner).await?;
        if grant.owner != owner {
            return Err(IcloudAuthError::InvalidAttempt);
        }
        Ok(grant)
    }

    async fn login(
        &self,
        link_id: Uuid,
        generation: i64,
        sync_generation: i64,
    ) -> Result<IcloudLogin, IcloudAuthError> {
        let stored = self
            .repo
            .active_grant(link_id, generation, sync_generation)
            .await?;
        let password = self
            .cipher
            .decrypt(&stored.owner.to_string(), &stored.email, &stored.envelope)
            .await
            .map_err(|error| {
                tracing::error!(?error, "iCloud password decryption failed");
                IcloudAuthError::ReauthorizationRequired
            })?;
        IcloudLogin::new(&stored.email, password.as_str())
            .map_err(|_| IcloudAuthError::ReauthorizationRequired)
    }

    async fn revoke(
        &self,
        grant_id: Uuid,
        generation: i64,
        owner: &str,
    ) -> Result<(), IcloudAuthError> {
        self.repo.revoke(grant_id, generation, owner).await
    }
}
