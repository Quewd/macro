//! Each user's one ongoing thread with Q, the built-in assistant.
//!
//! Q reopens the same agent session on every device instead of starting a new
//! one. The thread is the user's own session: only its owner can make it their
//! Q thread. Deleting the session forgets it, so the next open starts a new one.

use entity_access::domain::models::{EntityAccessReceipt, OwnerAccessLevel};
use quewd_user_id::user_id::QuewdUserIdStr;

use super::auto_archive::session_id;
use super::error::{AgentSessionError, Result};
use super::model::AgentSessionId;

#[cfg(test)]
mod test;

/// Storage for each user's Q thread.
pub trait QThreadRepo: Send + Sync + 'static {
    /// The user's Q thread, or `None` when they have not opened Q yet.
    fn user_q_thread(
        &self,
        user: &QuewdUserIdStr<'static>,
    ) -> impl Future<Output = Result<Option<AgentSessionId>>> + Send;

    /// Make `session` the user's Q thread, replacing any earlier one.
    fn set_user_q_thread(
        &self,
        user: &QuewdUserIdStr<'static>,
        session: AgentSessionId,
    ) -> impl Future<Output = Result<()>> + Send;
}

/// Reading and choosing the caller's Q thread.
pub trait QThread: Send + Sync + 'static {
    /// The caller's Q thread, or `None` when they have not opened Q yet.
    fn thread(
        &self,
        user: &QuewdUserIdStr<'static>,
    ) -> impl Future<Output = Result<Option<AgentSessionId>>> + Send;

    /// Make the session `access` covers its owner's Q thread. The session it now is.
    fn set_thread(
        &self,
        access: &EntityAccessReceipt<OwnerAccessLevel>,
    ) -> impl Future<Output = Result<AgentSessionId>> + Send;
}

/// The Q thread over its store.
pub struct QThreadService<R> {
    repo: R,
}

impl<R> QThreadService<R> {
    /// Build the service over the store.
    pub fn new(repo: R) -> Self {
        Self { repo }
    }
}

impl<R: QThreadRepo> QThread for QThreadService<R> {
    async fn thread(&self, user: &QuewdUserIdStr<'static>) -> Result<Option<AgentSessionId>> {
        self.repo.user_q_thread(user).await
    }

    async fn set_thread(
        &self,
        access: &EntityAccessReceipt<OwnerAccessLevel>,
    ) -> Result<AgentSessionId> {
        let session = session_id(access)?;
        // Only a person has a Q thread; a bot or internal caller owning the
        // session has none to set.
        let user = access
            .get_authenticated_user()
            .map_err(|_| AgentSessionError::Forbidden)?;
        self.repo.set_user_q_thread(user, session).await?;
        Ok(session)
    }
}
