use crate::api::context::{ApiContext, AuthorizationService};
use axum::{
    Json,
    extract::{self, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use quewd_authorization::{InternalOnly, QuewdAuthorizationExtractor};
use model::{
    authentication::webhooks::populate_jwt::{PopulateJwtWebhook, PopulateJwtWebhookResponse},
    user::UserInfoWithQuewdUserId,
};

/// Populate user jwt webhook
#[tracing::instrument(skip(ctx, req, _internal_authorization))]
pub async fn handler(
    State(ctx): State<ApiContext>,
    _internal_authorization: QuewdAuthorizationExtractor<AuthorizationService, InternalOnly>,
    extract::Json(req): extract::Json<PopulateJwtWebhook>,
) -> Result<Response, Response> {
    let email = req.email.to_lowercase();

    tracing::trace!(email, "populating user");

    let UserInfoWithQuewdUserId {
        id: user_id,
        organization_id,
        email: _,
        macro_user_id,
    } = quewd_db_client::user::get::get_user_info_by_email(&ctx.db, &email)
        .await
        .map_err(|e| {
            tracing::error!(email, "failed to get user info");
            (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response()
        })?;

    Ok((
        StatusCode::OK,
        Json(PopulateJwtWebhookResponse {
            user_id,
            organization_id,
            root_macro_id: macro_user_id,
        }),
    )
        .into_response())
}
