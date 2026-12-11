//! System status service implementation.

#[cfg(test)]
mod test;

use chrono::Utc;
use quewd_user_id::{cowlike::CowLike, user_id::MacroUserIdStr};
use roles_and_permissions::domain::port::{StaffDirectory, is_staff};

use crate::domain::{
    models::{CurrentSystemStatus, StatusUpdate, SystemStatus, SystemStatusError},
    ports::{StatusBroadcaster, SystemStatusRepo, SystemStatusService},
};

/// Most updates the history lists.
const HISTORY_LIMIT: u16 = 100;

/// The concrete system status service.
pub struct SystemStatusServiceImpl<R, B, S> {
    repo: R,
    broadcaster: B,
    staff: S,
}

impl<R, B, S> SystemStatusServiceImpl<R, B, S> {
    /// Create a service over the given storage, broadcaster, and staff list.
    pub fn new(repo: R, broadcaster: B, staff: S) -> Self {
        Self {
            repo,
            broadcaster,
            staff,
        }
    }
}

impl<R: SystemStatusRepo, B: StatusBroadcaster, S: StaffDirectory + 'static> SystemStatusService
    for SystemStatusServiceImpl<R, B, S>
{
    #[tracing::instrument(skip_all, err)]
    async fn current_status(&self) -> Result<CurrentSystemStatus, SystemStatusError> {
        let latest = self
            .repo
            .latest_update()
            .await
            .map_err(|e| rootcause::Report::new(e).into_dynamic())?;
        Ok(latest.into())
    }

    #[tracing::instrument(skip_all, err)]
    async fn history(
        &self,
        caller: &MacroUserIdStr<'_>,
    ) -> Result<Vec<StatusUpdate>, SystemStatusError> {
        require_staff(&self.staff, caller).await?;
        Ok(self
            .repo
            .list_updates(HISTORY_LIMIT)
            .await
            .map_err(|e| rootcause::Report::new(e).into_dynamic())?)
    }

    #[tracing::instrument(
        name = "system_status.set",
        skip_all,
        fields(
            status_update.id = tracing::field::Empty,
            broadcast.ok = tracing::field::Empty,
        ),
        err
    )]
    async fn set_status(
        &self,
        caller: &MacroUserIdStr<'_>,
        status: SystemStatus,
    ) -> Result<StatusUpdate, SystemStatusError> {
        require_staff(&self.staff, caller).await?;

        let update = StatusUpdate {
            id: quewd_uuid::generate_uuid_v7(),
            status,
            user_id: caller.clone().into_owned(),
            created_at: Utc::now(),
        };
        tracing::Span::current().record("status_update.id", tracing::field::display(update.id));
        self.repo
            .insert_update(&update)
            .await
            .map_err(|e| rootcause::Report::new(e).into_dynamic())?;

        // The update is stored, so it is the current status whether or not the
        // push lands: apps that miss it pick it up on their next fetch. Failing
        // here would only invite a retry that records the same status twice.
        let broadcast = self
            .broadcaster
            .broadcast(&Some(update.clone()).into())
            .await;
        tracing::Span::current().record("broadcast.ok", broadcast.is_ok());
        if let Err(error) = broadcast {
            tracing::warn!(error = ?error, "failed to broadcast system status");
        }

        Ok(update)
    }
}

async fn require_staff(
    staff: &impl StaffDirectory,
    user: &MacroUserIdStr<'_>,
) -> Result<(), SystemStatusError> {
    let staff = is_staff(staff, user)
        .await
        .map_err(|e| rootcause::Report::new(e).into_dynamic())?;
    if staff {
        Ok(())
    } else {
        Err(SystemStatusError::Forbidden)
    }
}
