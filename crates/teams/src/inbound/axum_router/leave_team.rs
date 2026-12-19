use axum::extract::State;
use entity_access::{
    domain::{models::MemberTeamRole, ports::EntityAccessService},
    inbound::axum_extractors::MacroUserTeamExtractorV2,
};
use model_error_response::ErrorResponse;
use quewd_authorization::MacroAuthorizationService;

use crate::domain::{model::RemoveUserFromTeamError, team_repo::TeamService};

use super::TeamRouterState;

/// The signed-in member leaves their team. Owners delete the team instead.
#[utoipa::path(
    delete,
    path = "/team/leave",
    operation_id = "leave_team",
    responses(
        (status = 200),
        (status = 400, body = ErrorResponse),
        (status = 401, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    ),
)]
#[tracing::instrument(skip_all, err)]
pub async fn handler<T: TeamService, Eas: EntityAccessService, Auth: MacroAuthorizationService>(
    access: MacroUserTeamExtractorV2<MemberTeamRole, Eas, Auth>,
    State(state): State<TeamRouterState<T, Eas, Auth>>,
) -> Result<(), RemoveUserFromTeamError> {
    state
        .service
        .leave_team(access.entity_access_receipt)
        .await?;
    Ok(())
}
