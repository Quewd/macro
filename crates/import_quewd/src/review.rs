//! `/quewd/review-comments`: timestamped text comments on an imported video's
//! review page. Only the person whose file it is can read or write them.

use crate::ids::{SOURCE, foreign_id};
use crate::inbound::{Error, QuewdRouterState, user_key};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use connectors::McpConnectionsService;
use quewd_authorization::{MacroAuthorizationExtractor, MacroAuthorizationService, UserOrInternal};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Most comments kept per file; a runaway client cannot fill the table.
const MAX_PER_FILE: i64 = 500;
const MAX_BODY: usize = 2000;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListQuery {
    pub file_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewComment {
    pub file_id: String,
    /// Where in the video the comment is about; none for a general comment.
    pub at_seconds: Option<f64>,
    pub body: String,
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    pub id: Uuid,
    pub at_seconds: Option<f64>,
    pub body: String,
    /// Seconds since 1970.
    pub created_at: f64,
}

const COLUMNS: &str = "id, at_seconds, body, EXTRACT(EPOCH FROM created_at)::float8 AS created_at";

/// The file must be one of the caller's own imported files.
async fn owns<S, Auth>(
    state: &QuewdRouterState<S, Auth>,
    owner: &str,
    file_id: &str,
) -> Result<(), Error> {
    let found: Option<i32> = sqlx::query_scalar(
        "SELECT 1 FROM foreign_entity WHERE foreign_entity_source = $1 AND stored_for_id = $2 \
         AND stored_for_auth_entity = 'user' AND foreign_entity_id = $3 LIMIT 1",
    )
    .bind(SOURCE)
    .bind(owner)
    .bind(foreign_id("file", file_id))
    .fetch_optional(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    found.map(|_| ()).ok_or(Error::NotFound)
}

#[tracing::instrument(skip_all)]
pub(crate) async fn list_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
    Query(q): Query<ListQuery>,
) -> Result<Json<Vec<Comment>>, Error> {
    let owner = user_key(&authorization);
    owns(&state, &owner, &q.file_id).await?;
    let rows = sqlx::query_as::<_, Comment>(&format!(
        "SELECT {COLUMNS} FROM quewd_review_comment WHERE owner_id = $1 AND file_id = $2 \
         ORDER BY at_seconds NULLS LAST, created_at LIMIT {MAX_PER_FILE}"
    ))
    .bind(&owner)
    .bind(&q.file_id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(Json(rows))
}

#[tracing::instrument(skip_all)]
pub(crate) async fn add_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
    Json(request): Json<NewComment>,
) -> Result<Json<Comment>, Error> {
    let body = request.body.trim();
    if body.is_empty() {
        return Err(Error::Invalid("a comment cannot be empty"));
    }
    if body.chars().count() > MAX_BODY {
        return Err(Error::Invalid("that comment is too long"));
    }
    if let Some(at) = request.at_seconds {
        if !at.is_finite() || at < 0.0 {
            return Err(Error::Invalid("the time must be zero or more seconds"));
        }
    }
    let owner = user_key(&authorization);
    owns(&state, &owner, &request.file_id).await?;
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM quewd_review_comment WHERE owner_id = $1 AND file_id = $2",
    )
    .bind(&owner)
    .bind(&request.file_id)
    .fetch_one(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    if count >= MAX_PER_FILE {
        return Err(Error::Invalid(
            "this video has the most comments it can hold",
        ));
    }
    let comment = sqlx::query_as::<_, Comment>(&format!(
        "INSERT INTO quewd_review_comment (id, owner_id, file_id, at_seconds, body) \
         VALUES ($1, $2, $3, $4, $5) RETURNING {COLUMNS}"
    ))
    .bind(Uuid::now_v7())
    .bind(&owner)
    .bind(&request.file_id)
    .bind(request.at_seconds)
    .bind(body)
    .fetch_one(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(Json(comment))
}

#[tracing::instrument(skip_all)]
pub(crate) async fn delete_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, Error> {
    let owner = user_key(&authorization);
    let done = sqlx::query("DELETE FROM quewd_review_comment WHERE id = $1 AND owner_id = $2")
        .bind(id)
        .bind(&owner)
        .execute(&state.db)
        .await
        .map_err(|_| Error::Failed)?;
    if done.rows_affected() == 0 {
        return Err(Error::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}
