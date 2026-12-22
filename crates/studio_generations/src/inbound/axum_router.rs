//! HTTP adapter for Studio History, served by the cognition API.

use std::sync::Arc;

use axum::{
    Json, Router,
    extract::{FromRef, Path, Query, State, rejection::JsonRejection},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, patch, post},
};
use chrono::{DateTime, Utc};
use image_generation::domain::models::PendingHistoryRecord;
use image_generation::inbound::axum_router::{
    GenerateImageAspectRatio, GenerateImageFailure, GenerateImageReference,
};
use model_owner::CreationPrincipal;
use quewd_authorization::{
    AccountHolderOrInternal, QuewdAuthorizationExtractor, QuewdAuthorizationService,
    QuewdAuthorizationState, UserOrInternal,
};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::domain::models::{
    DEFAULT_PAGE_SIZE, HistoryCursor, HistoryPage, HistoryQuery, StudioError, StudioGeneration,
    StudioImageRequest,
};
use crate::domain::ports::StudioService;

#[cfg(all(test, feature = "postgres"))]
mod test;

/// Router state for the Studio endpoints.
pub struct StudioRouterState<S, Auth> {
    service: Arc<S>,
    authorization_state: QuewdAuthorizationState<Auth>,
}

impl<S, Auth> Clone for StudioRouterState<S, Auth> {
    fn clone(&self) -> Self {
        Self {
            service: self.service.clone(),
            authorization_state: self.authorization_state.clone(),
        }
    }
}

impl<S, Auth> StudioRouterState<S, Auth> {
    /// Router state from a shared service and the caller authorization.
    pub fn new(service: Arc<S>, authorization_state: QuewdAuthorizationState<Auth>) -> Self {
        Self {
            service,
            authorization_state,
        }
    }
}

impl<S, Auth> FromRef<StudioRouterState<S, Auth>> for QuewdAuthorizationState<Auth> {
    fn from_ref(state: &StudioRouterState<S, Auth>) -> Self {
        state.authorization_state.clone()
    }
}

/// A picture to make with Studio's image tool.
#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StudioImageBody {
    /// Description of the image.
    pub prompt: String,
    /// Shape; the model default when omitted.
    #[serde(default)]
    pub aspect_ratio: Option<GenerateImageAspectRatio>,
    /// Up to three reference images, in prompt order.
    #[serde(default)]
    pub reference_images: Vec<GenerateImageReference>,
}

/// Which History page to read.
#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
#[into_params(parameter_in = Query)]
pub struct HistoryParams {
    /// Only this tool's rows.
    pub tool: Option<String>,
    /// Start after the row created at this time (with `beforeId`).
    pub before_created_at: Option<DateTime<Utc>>,
    /// Start after this row id (with `beforeCreatedAt`).
    pub before_id: Option<uuid::Uuid>,
    /// Page size, at most 100.
    pub limit: Option<u32>,
}

/// Link a History row to its copy in Assets.
#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LinkDocumentBody {
    /// The Assets document id.
    pub document_id: String,
}

/// The Assets folder Studio saves into.
#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AssetsFolderBody {
    /// The folder id; `null` before one is saved.
    pub folder_id: Option<String>,
}

/// A failed Studio request.
#[derive(Debug, Deserialize, Serialize, ToSchema)]
pub struct StudioErrorBody {
    /// What went wrong, for the person.
    pub error: String,
    /// Stable failure code.
    pub code: String,
    /// With `history_unavailable`: the made image, to send to
    /// `POST /studio/generations/record` so it is kept.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub record: Option<PendingHistoryRecord>,
}

/// Build the Studio router.
///
/// - `POST /studio/generations/image`: make a picture and record it.
/// - `GET /studio/generations`: the caller's History, newest first.
/// - `PATCH|DELETE /studio/generations/{id}`: link to Assets, or remove.
/// - `POST /studio/generations/{id}/assets`: copy into the Studio folder.
/// - `POST /studio/generations/record`: keep a made image whose row failed.
/// - `GET|PUT /studio/assets-folder`: the folder Studio saves into.
pub fn studio_router<S, Auth, T>(state: StudioRouterState<S, Auth>) -> Router<T>
where
    S: StudioService,
    Auth: QuewdAuthorizationService,
    T: Send + Sync + Clone + 'static,
{
    Router::new()
        .route(
            "/studio/generations/image",
            post(generate_image_handler::<S, Auth>),
        )
        .route("/studio/generations", get(history_handler::<S, Auth>))
        .route(
            "/studio/generations/{id}",
            patch(link_document_handler::<S, Auth>).delete(delete_handler::<S, Auth>),
        )
        .route(
            "/studio/generations/{id}/assets",
            post(save_to_assets_handler::<S, Auth>),
        )
        .route(
            "/studio/generations/record",
            post(record_handler::<S, Auth>),
        )
        .route(
            "/studio/assets-folder",
            get(get_assets_folder_handler::<S, Auth>)
                .put(put_assets_folder_handler::<S, Auth>)
                .delete(delete_assets_folder_handler::<S, Auth>),
        )
        .with_state(state)
}

fn bad_request(rejection: &JsonRejection) -> StudioError {
    StudioError::BadRequest(rejection.body_text())
}

/// Make a picture with Nano Banana and record it in the caller's History.
/// Charged to the caller's AI allowance.
#[utoipa::path(
    post,
    path = "/studio/generations/image",
    operation_id = "studio_generate_image",
    tag = "studio",
    request_body = StudioImageBody,
    responses(
        (status = 200, body = StudioGeneration),
        (status = 400, body = StudioErrorBody),
        (status = 401, description = "Unauthorized"),
        (status = 402, body = StudioErrorBody),
        (status = 422, body = StudioErrorBody),
        (status = 502, body = StudioErrorBody),
        (status = 503, body = StudioErrorBody),
    )
)]
pub async fn generate_image_handler<S: StudioService, Auth: QuewdAuthorizationService>(
    State(state): State<StudioRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    body: Result<Json<StudioImageBody>, JsonRejection>,
) -> Result<Json<StudioGeneration>, StudioError> {
    let Json(body) = body.map_err(|r| bad_request(&r))?;
    let principal = CreationPrincipal::User(user.authorization.user.macro_user_id.clone());
    let generation = state
        .service
        .generate_image(
            &principal,
            StudioImageRequest {
                prompt: body.prompt,
                aspect_ratio: body.aspect_ratio.map(Into::into),
                reference_images: body.reference_images.into_iter().map(Into::into).collect(),
            },
        )
        .await?;
    Ok(Json(generation))
}

/// The caller's History, newest first.
#[utoipa::path(
    get,
    path = "/studio/generations",
    operation_id = "studio_history",
    tag = "studio",
    params(HistoryParams),
    responses(
        (status = 200, body = HistoryPage),
        (status = 400, body = StudioErrorBody),
        (status = 401, description = "Unauthorized"),
    )
)]
pub async fn history_handler<S: StudioService, Auth: QuewdAuthorizationService>(
    State(state): State<StudioRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Query(params): Query<HistoryParams>,
) -> Result<Json<HistoryPage>, StudioError> {
    let before = match (params.before_created_at, params.before_id) {
        (Some(created_at), Some(id)) => Some(HistoryCursor { created_at, id }),
        (None, None) => None,
        _ => {
            return Err(StudioError::BadRequest(
                "beforeCreatedAt and beforeId go together".into(),
            ));
        }
    };
    let page = state
        .service
        .history(
            &user.authorization.user.macro_user_id,
            HistoryQuery {
                tool: params.tool,
                before,
                limit: params.limit.unwrap_or(DEFAULT_PAGE_SIZE),
            },
        )
        .await?;
    Ok(Json(page))
}

/// Link one of the caller's History rows to its Assets copy.
#[utoipa::path(
    patch,
    path = "/studio/generations/{id}",
    operation_id = "studio_link_document",
    tag = "studio",
    params(("id" = uuid::Uuid, Path, description = "Generation id")),
    request_body = LinkDocumentBody,
    responses(
        (status = 200, body = StudioGeneration),
        (status = 400, body = StudioErrorBody),
        (status = 404, body = StudioErrorBody),
    )
)]
pub async fn link_document_handler<S: StudioService, Auth: QuewdAuthorizationService>(
    State(state): State<StudioRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, AccountHolderOrInternal>,
    Path(id): Path<uuid::Uuid>,
    body: Result<Json<LinkDocumentBody>, JsonRejection>,
) -> Result<Json<StudioGeneration>, StudioError> {
    let Json(body) = body.map_err(|r| bad_request(&r))?;
    let generation = state
        .service
        .set_document(&user.authorization.user.macro_user_id, id, body.document_id)
        .await?;
    Ok(Json(generation))
}

/// Copy one of the caller's History rows into their Studio folder in Assets,
/// unless it is already there. Two calls at once leave one copy.
#[utoipa::path(
    post,
    path = "/studio/generations/{id}/assets",
    operation_id = "studio_save_to_assets",
    tag = "studio",
    params(("id" = uuid::Uuid, Path, description = "Generation id")),
    responses(
        (status = 200, body = StudioGeneration),
        (status = 404, body = StudioErrorBody),
        (status = 503, body = StudioErrorBody),
    )
)]
pub async fn save_to_assets_handler<S: StudioService, Auth: QuewdAuthorizationService>(
    State(state): State<StudioRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, AccountHolderOrInternal>,
    Path(id): Path<uuid::Uuid>,
) -> Result<Json<StudioGeneration>, StudioError> {
    let principal = CreationPrincipal::User(user.authorization.user.macro_user_id.clone());
    let generation = state.service.save_to_assets(&principal, id).await?;
    Ok(Json(generation))
}

/// Keep a made image whose History row could not be written, as the image
/// call answered it (`historyRetry`): writes the caller's row once and
/// links the Assets copy already made when the caller owns it.
#[utoipa::path(
    post,
    path = "/studio/generations/record",
    operation_id = "studio_record",
    tag = "studio",
    request_body = PendingHistoryRecord,
    responses(
        (status = 200, body = StudioGeneration),
        (status = 400, body = StudioErrorBody),
        (status = 503, body = StudioErrorBody),
    )
)]
pub async fn record_handler<S: StudioService, Auth: QuewdAuthorizationService>(
    State(state): State<StudioRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, AccountHolderOrInternal>,
    body: Result<Json<PendingHistoryRecord>, JsonRejection>,
) -> Result<Json<StudioGeneration>, StudioError> {
    let Json(record) = body.map_err(|r| bad_request(&r))?;
    let principal = CreationPrincipal::User(user.authorization.user.macro_user_id.clone());
    let generation = state.service.record(&principal, record).await?;
    Ok(Json(generation))
}

/// Remove one of the caller's History rows; its Assets copy stays.
#[utoipa::path(
    delete,
    path = "/studio/generations/{id}",
    operation_id = "studio_delete_generation",
    tag = "studio",
    params(("id" = uuid::Uuid, Path, description = "Generation id")),
    responses(
        (status = 204, description = "Removed"),
        (status = 404, body = StudioErrorBody),
    )
)]
pub async fn delete_handler<S: StudioService, Auth: QuewdAuthorizationService>(
    State(state): State<StudioRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, AccountHolderOrInternal>,
    Path(id): Path<uuid::Uuid>,
) -> Result<StatusCode, StudioError> {
    state
        .service
        .delete(&user.authorization.user.macro_user_id, id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The Assets folder Studio saves the caller's generations into.
#[utoipa::path(
    get,
    path = "/studio/assets-folder",
    operation_id = "studio_get_assets_folder",
    tag = "studio",
    responses((status = 200, body = AssetsFolderBody))
)]
pub async fn get_assets_folder_handler<S: StudioService, Auth: QuewdAuthorizationService>(
    State(state): State<StudioRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
) -> Result<Json<AssetsFolderBody>, StudioError> {
    let folder_id = state
        .service
        .assets_folder(&user.authorization.user.macro_user_id)
        .await?;
    Ok(Json(AssetsFolderBody { folder_id }))
}

/// Save the Assets folder Studio saves into.
#[utoipa::path(
    put,
    path = "/studio/assets-folder",
    operation_id = "studio_put_assets_folder",
    tag = "studio",
    request_body = AssetsFolderBody,
    responses(
        (status = 200, body = AssetsFolderBody, description = "The folder kept: the one already saved, if any"),
        (status = 400, body = StudioErrorBody),
    )
)]
pub async fn put_assets_folder_handler<S: StudioService, Auth: QuewdAuthorizationService>(
    State(state): State<StudioRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, AccountHolderOrInternal>,
    body: Result<Json<AssetsFolderBody>, JsonRejection>,
) -> Result<Json<AssetsFolderBody>, StudioError> {
    let Json(body) = body.map_err(|r| bad_request(&r))?;
    let folder_id = body
        .folder_id
        .ok_or_else(|| StudioError::BadRequest("folderId is required".into()))?;
    let kept = state
        .service
        .set_assets_folder(&user.authorization.user.macro_user_id, folder_id)
        .await?;
    Ok(Json(AssetsFolderBody {
        folder_id: Some(kept),
    }))
}

/// Forget the saved Assets folder after it was deleted there, only while it is
/// still the folder named; Studio makes a new one on the next save.
#[utoipa::path(
    delete,
    path = "/studio/assets-folder",
    operation_id = "studio_clear_assets_folder",
    tag = "studio",
    request_body = AssetsFolderBody,
    responses(
        (status = 204, description = "Forgotten (or already another folder)"),
        (status = 400, body = StudioErrorBody),
    )
)]
pub async fn delete_assets_folder_handler<S: StudioService, Auth: QuewdAuthorizationService>(
    State(state): State<StudioRouterState<S, Auth>>,
    user: QuewdAuthorizationExtractor<Auth, AccountHolderOrInternal>,
    body: Result<Json<AssetsFolderBody>, JsonRejection>,
) -> Result<StatusCode, StudioError> {
    let Json(body) = body.map_err(|r| bad_request(&r))?;
    let folder_id = body
        .folder_id
        .ok_or_else(|| StudioError::BadRequest("folderId is required".into()))?;
    state
        .service
        .clear_assets_folder(&user.authorization.user.macro_user_id, folder_id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

impl IntoResponse for StudioError {
    fn into_response(self) -> Response {
        let mut record = None;
        let (status, code, message) = match self {
            StudioError::NotRecorded(pending) => {
                record = Some(*pending);
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "history_unavailable",
                    "Made, but not saved to Studio History; try again".to_string(),
                )
            }
            StudioError::Image(error) => return GenerateImageFailure::from(error).into_response(),
            StudioError::NotFound => (StatusCode::NOT_FOUND, "not_found", "Not found".to_string()),
            StudioError::BadRequest(message) => (StatusCode::BAD_REQUEST, "bad_request", message),
            StudioError::UserRequired => (
                StatusCode::FORBIDDEN,
                "user_required",
                StudioError::UserRequired.to_string(),
            ),
            StudioError::AssetsUnavailable => (
                StatusCode::SERVICE_UNAVAILABLE,
                "assets_unavailable",
                "Not saved to Assets; try again".to_string(),
            ),
            StudioError::Internal(report) => {
                tracing::error!(error = ?report, "studio internal error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "internal",
                    "Something went wrong; try again".to_string(),
                )
            }
        };
        (
            status,
            Json(StudioErrorBody {
                error: message,
                code: code.to_string(),
                record,
            }),
        )
            .into_response()
    }
}
