//! Unified entity-mutation capability impls for calls.

#[cfg(test)]
mod test;

use entity_access::domain::models::{
    AccessError, EntityAccessReceipt, OwnerAccessLevel, RequiredPermission, ViewAccessLevel,
};
use entity_mutation::{
    DeleteEntityPermanently, EntityMutationEffect, EntityMutationErrorCode, RenameEntity,
    UpdateEntitySharePolicy,
};
use quewd_event_broker::MacroEventBroker;
use model_entity::Entity;
use models_permissions::share_permission::UpdateSharePermissionRequestV2;

use super::{
    models::{CallError, EditCallRecordRequest},
    ports::CallService,
    service::CallServiceImpl,
};
use connection::domain::ports::ConnectionService;
use notification::domain::{ports::VoipPushSender, service::NotificationIngress};

use crate::domain::ports::{
    CallRepository, CallRtcClient, CallSummarizer, RecordingStorage, VoiceRepository,
};

impl From<CallError> for EntityMutationErrorCode {
    fn from(error: CallError) -> Self {
        match error {
            error @ (CallError::NotFound(_) | CallError::Ended) => {
                Self::not_found(rootcause::report!(error))
            }
            error @ (CallError::Auth | CallError::NotInCall) => {
                Self::forbidden(rootcause::report!(error))
            }
            error @ CallError::InvalidRequest(_) => Self::invalid(rootcause::report!(error)),
            error @ CallError::Forbidden(_) => Self::forbidden(rootcause::report!(error)),
            error @ (CallError::AlreadyInCall(_)
            | CallError::InOtherCall
            | CallError::AlreadyConnected
            | CallError::RateLimited
            | CallError::Conflict(_)) => Self::conflict(rootcause::report!(error)),
            error @ CallError::Internal(_) => Self::internal(rootcause::report!(error)),
        }
    }
}

/// Map an access-domain error onto the public mutation vocabulary.
fn access_error(error: AccessError) -> EntityMutationErrorCode {
    match error {
        error @ (AccessError::Unauthorized | AccessError::UnauthorizedWithMessage(_)) => {
            EntityMutationErrorCode::forbidden(rootcause::report!(error))
        }
        error @ AccessError::NotFound(_) => {
            EntityMutationErrorCode::not_found(rootcause::report!(error))
        }
        error @ AccessError::BadRequest(_) => {
            EntityMutationErrorCode::invalid(rootcause::report!(error))
        }
        error @ (AccessError::Unavailable(_) | AccessError::Internal(_)) => {
            EntityMutationErrorCode::internal(rootcause::report!(error))
        }
    }
}

/// Reject the mutation while the call is still active.
async fn require_archived_call<S: CallService, T: RequiredPermission + Clone>(
    service: &S,
    receipt: &EntityAccessReceipt<T>,
    operation: &str,
) -> Result<(), EntityMutationErrorCode> {
    let view_receipt = receipt
        .clone()
        .try_into_requirement::<ViewAccessLevel>()
        .map_err(access_error)?;
    if service.get_call_record(view_receipt).await?.is_active {
        return Err(EntityMutationErrorCode::conflict(rootcause::report!(
            format!("cannot {operation} an active call")
        )));
    }
    Ok(())
}

impl<R, C, Cn, E, N, S, Sm, V, Vr, B> RenameEntity
    for CallServiceImpl<R, C, Cn, E, N, S, Sm, V, Vr, B>
where
    R: CallRepository,
    C: CallRtcClient,
    Cn: ConnectionService,
    E: entity_access::domain::ports::EntityAccessService,
    N: NotificationIngress,
    S: RecordingStorage,
    Sm: CallSummarizer,
    V: VoipPushSender,
    Vr: VoiceRepository,
    B: MacroEventBroker,
    Self: CallService,
{
    // Any viewer reaches the service, which admits only the creator and an
    // owner or admin of the creator's team; channel members hold Comment.
    type Receipt = ViewAccessLevel;

    async fn rename_entity(
        &self,
        entity: Entity<'static>,
        receipt: EntityAccessReceipt<Self::Receipt>,
        display_name: String,
    ) -> Result<Vec<EntityMutationEffect>, EntityMutationErrorCode> {
        require_archived_call(self, &receipt, "rename").await?;
        self.edit_call_record(
            receipt,
            EditCallRecordRequest {
                share_permission: None,
                share_with_team: None,
                custom_name: Some(display_name),
            },
        )
        .await?;
        Ok(vec![EntityMutationEffect::updated(entity)])
    }
}

impl<R, C, Cn, E, N, S, Sm, V, Vr, B> UpdateEntitySharePolicy
    for CallServiceImpl<R, C, Cn, E, N, S, Sm, V, Vr, B>
where
    R: CallRepository,
    C: CallRtcClient,
    Cn: ConnectionService,
    E: entity_access::domain::ports::EntityAccessService,
    N: NotificationIngress,
    S: RecordingStorage,
    Sm: CallSummarizer,
    V: VoipPushSender,
    Vr: VoiceRepository,
    B: MacroEventBroker,
    Self: CallService,
{
    // Resharing a call is its creator's alone: channel members (outside
    // clients included) hold Comment.
    type Receipt = OwnerAccessLevel;

    async fn update_share_policy(
        &self,
        entity: Entity<'static>,
        receipt: EntityAccessReceipt<Self::Receipt>,
        policy: UpdateSharePermissionRequestV2,
    ) -> Result<Vec<EntityMutationEffect>, EntityMutationErrorCode> {
        require_archived_call(self, &receipt, "update sharing for").await?;
        let receipt = receipt
            .try_into_requirement::<ViewAccessLevel>()
            .map_err(access_error)?;
        self.edit_call_record(
            receipt,
            EditCallRecordRequest {
                share_permission: Some(policy),
                share_with_team: None,
                custom_name: None,
            },
        )
        .await?;
        Ok(vec![EntityMutationEffect::updated(entity)])
    }
}

impl<R, C, Cn, E, N, S, Sm, V, Vr, B> DeleteEntityPermanently
    for CallServiceImpl<R, C, Cn, E, N, S, Sm, V, Vr, B>
where
    R: CallRepository,
    C: CallRtcClient,
    Cn: ConnectionService,
    E: entity_access::domain::ports::EntityAccessService,
    N: NotificationIngress,
    S: RecordingStorage,
    Sm: CallSummarizer,
    V: VoipPushSender,
    Vr: VoiceRepository,
    B: MacroEventBroker,
    Self: CallService,
{
    // Any viewer reaches the service, which admits only the creator and an
    // owner or admin of the creator's team; channel members hold Comment.
    type Receipt = ViewAccessLevel;

    async fn delete_entity_permanently(
        &self,
        entity: Entity<'static>,
        receipt: EntityAccessReceipt<Self::Receipt>,
    ) -> Result<Vec<EntityMutationEffect>, EntityMutationErrorCode> {
        require_archived_call(self, &receipt, "permanently delete").await?;
        self.delete_call_record(receipt).await?;
        Ok(vec![EntityMutationEffect::deleted(entity)])
    }
}
