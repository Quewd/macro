//! Settings: see every lesson and delete the ones that are wrong.

use crate::domain::{Lesson, LessonsError, LessonsRepo, LessonsService};
use axum::{
    Json, Router,
    extract::{FromRef, Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
};
use quewd_authorization::{
    ActingUser, QuewdAuthorizationExtractor, QuewdAuthorizationService, QuewdAuthorizationState,
};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;

pub struct LessonsRouterState<R, Auth> {
    pub service: LessonsService<R>,
    pub authorization_state: QuewdAuthorizationState<Auth>,
}

impl<R, Auth> Clone for LessonsRouterState<R, Auth> {
    fn clone(&self) -> Self {
        Self {
            service: self.service.clone(),
            authorization_state: self.authorization_state.clone(),
        }
    }
}

impl<R, Auth> FromRef<LessonsRouterState<R, Auth>> for LessonsService<R> {
    fn from_ref(state: &LessonsRouterState<R, Auth>) -> Self {
        state.service.clone()
    }
}

impl<R, Auth> FromRef<LessonsRouterState<R, Auth>> for QuewdAuthorizationState<Auth> {
    fn from_ref(state: &LessonsRouterState<R, Auth>) -> Self {
        state.authorization_state.clone()
    }
}

pub fn lessons_router<R, Auth, S>(state: LessonsRouterState<R, Auth>) -> Router<S>
where
    R: LessonsRepo,
    Auth: QuewdAuthorizationService,
    S: Send + Sync + Clone + 'static,
{
    Router::new()
        .route("/lessons", get(list_lessons_handler::<R, Auth>))
        .route(
            "/lessons/{id}",
            axum::routing::delete(delete_lesson_handler::<R, Auth>),
        )
        .with_state(state)
}

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LessonsResponse {
    pub lessons: Vec<Lesson>,
}

#[derive(Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
#[into_params(parameter_in = Query)]
pub struct ListLessonsParams {
    /// Also list lessons that were contradicted and are no longer used.
    pub include_retired: Option<bool>,
}

#[derive(Serialize, ToSchema)]
pub struct LessonsErrorBody {
    pub error: String,
}

/// List the caller's lessons, newest first.
#[utoipa::path(
    get,
    operation_id = "list_lessons",
    path = "/lessons",
    params(ListLessonsParams),
    responses(
        (status = 200, description = "The caller's lessons", body = LessonsResponse),
        (status = 500, description = "Internal server error", body = LessonsErrorBody),
    ),
    tag = "lessons"
)]
#[tracing::instrument(skip_all, fields(actor = %user.acting_entity()))]
pub async fn list_lessons_handler<R: LessonsRepo, Auth: QuewdAuthorizationService>(
    State(service): State<LessonsService<R>>,
    user: QuewdAuthorizationExtractor<Auth, ActingUser>,
    Query(params): Query<ListLessonsParams>,
) -> Response {
    let user = user.authorization.user;

    match service
        .list(user.macro_user_id.as_ref(), params.include_retired.unwrap_or(true))
        .await
    {
        Ok(lessons) => Json(LessonsResponse { lessons }).into_response(),
        Err(error) => lessons_error_response(error),
    }
}

/// Delete one of the caller's lessons.
#[utoipa::path(
    delete,
    operation_id = "delete_lesson",
    path = "/lessons/{id}",
    params(("id" = Uuid, Path, description = "The lesson id")),
    responses(
        (status = 204, description = "Deleted"),
        (status = 404, description = "No such lesson", body = LessonsErrorBody),
        (status = 500, description = "Internal server error", body = LessonsErrorBody),
    ),
    tag = "lessons"
)]
#[tracing::instrument(skip_all, fields(actor = %user.acting_entity(), %id))]
pub async fn delete_lesson_handler<R: LessonsRepo, Auth: QuewdAuthorizationService>(
    State(service): State<LessonsService<R>>,
    user: QuewdAuthorizationExtractor<Auth, ActingUser>,
    Path(id): Path<Uuid>,
) -> Response {
    let user = user.authorization.user;

    match service.delete(user.macro_user_id.as_ref(), id).await {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(error) => lessons_error_response(error),
    }
}

fn lessons_error_response(error: LessonsError) -> Response {
    let (status, message) = match &error {
        LessonsError::NotFound => (StatusCode::NOT_FOUND, error.to_string()),
        LessonsError::Invalid(message) => (StatusCode::BAD_REQUEST, message.clone()),
        LessonsError::Db(source) => {
            tracing::error!(error = ?source, "lessons request failed");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                "lessons are temporarily unavailable".to_owned(),
            )
        }
    };

    (status, Json(LessonsErrorBody { error: message })).into_response()
}
