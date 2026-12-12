//! `POST /link/icloud`: connect an iCloud Mail inbox with an app-specific password.

use axum::{
    Json,
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use model::response::ErrorResponse;
use quewd_authorization::{AccountHolderOrInternal, MacroAuthorizationExtractor};
use upstream_error::{UpstreamError, UpstreamErrorResponse, UpstreamFailure};

use crate::{
    api::{
        context::{ApiContext, AuthorizationService},
        link::pending_links::{TooManyPendingLinksResponse, too_many_pending_links},
    },
    domain::icloud::IcloudAuthError,
};

/// The iCloud Mail address and its app-specific password.
#[derive(serde::Deserialize, utoipa::ToSchema)]
pub struct ConnectIcloudRequest {
    /// The iCloud Mail address.
    pub email: String,
    /// An app-specific password made at account.apple.com.
    pub app_password: String,
}

/// The attempt to pass to the email service's inbox connection.
#[derive(serde::Serialize, serde::Deserialize, utoipa::ToSchema)]
pub struct ConnectIcloudResponse {
    /// The connect attempt; the email service turns it into an inbox.
    pub link_id: uuid::Uuid,
}

fn error_response(error: IcloudAuthError) -> Response {
    let status = match &error {
        IcloudAuthError::NotConfigured => StatusCode::NOT_FOUND,
        IcloudAuthError::InvalidLogin => StatusCode::BAD_REQUEST,
        // The user typed it: a refusal is theirs to fix, not an auth failure
        // of this request.
        IcloudAuthError::Rejected => StatusCode::UNPROCESSABLE_ENTITY,
        IcloudAuthError::PaymentRequired => StatusCode::PAYMENT_REQUIRED,
        IcloudAuthError::TooManyAttempts { retry_at } => {
            return too_many_pending_links(error.to_string(), *retry_at);
        }
        IcloudAuthError::InvalidAttempt | IcloudAuthError::ReauthorizationRequired => {
            StatusCode::FORBIDDEN
        }
        IcloudAuthError::Unavailable => {
            return UpstreamError {
                service: "iCloud Mail",
                failure: UpstreamFailure::Unavailable,
            }
            .into_response();
        }
    };
    (
        status,
        Json(ErrorResponse {
            message: error.to_string().into(),
        }),
    )
        .into_response()
}

/// Checks the address and app-specific password with iCloud, stores the
/// password encrypted, and starts an inbox connect attempt.
#[utoipa::path(
    post,
    operation_id = "connect_icloud",
    path = "/link/icloud",
    request_body = ConnectIcloudRequest,
    responses(
        (status = 200, body = ConnectIcloudResponse),
        (status = 400, body = ErrorResponse),
        (status = 401, body = ErrorResponse),
        (status = 402, body = ErrorResponse),
        (status = 404, body = ErrorResponse),
        (status = 422, body = ErrorResponse),
        (status = 429, body = TooManyPendingLinksResponse),
        (status = 503, body = UpstreamErrorResponse),
    )
)]
#[tracing::instrument(skip_all, fields(fusion_user_id=%authorization.authorization.user.user_context.fusion_user_id))]
pub async fn connect_icloud_handler(
    State(ctx): State<ApiContext>,
    authorization: MacroAuthorizationExtractor<AuthorizationService, AccountHolderOrInternal>,
    client_ip: quewd_middleware::tracking::ClientIp,
    Json(request): Json<ConnectIcloudRequest>,
) -> Response {
    let Some(service) = ctx.icloud_auth.as_ref() else {
        return error_response(IcloudAuthError::NotConfigured);
    };
    let Ok(owner) =
        uuid::Uuid::parse_str(&authorization.authorization.user.user_context.fusion_user_id)
    else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    match service
        .connect(
            owner,
            &client_ip.to_string(),
            &request.email,
            &request.app_password,
        )
        .await
    {
        Ok(link_id) => Json(ConnectIcloudResponse { link_id }).into_response(),
        Err(error) => error_response(error),
    }
}
