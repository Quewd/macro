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
use quewd_authorization::{QuewdAuthorizationExtractor, QuewdAuthorizationService, UserOrInternal};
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
    /// The name a guest typed; none for the owner's own comment.
    pub author_name: Option<String>,
}

const COLUMNS: &str =
    "id, at_seconds, body, EXTRACT(EPOCH FROM created_at)::float8 AS created_at, author_name";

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
pub(crate) async fn list_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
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
pub(crate) async fn add_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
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
pub(crate) async fn delete_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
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

// ---- Links the owner sends: a guest opens, comments by name, approves ----

const MAX_NAME: usize = 60;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewShare {
    /// One of the person's files: a review link with comments.
    pub file_id: Option<String>,
    /// One of the person's folders: a link that opens the files inside it
    /// (and in the folders below), up to the first 50 by name.
    pub folder_id: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedShare {
    /// Shown once: only its hash is kept.
    pub token: String,
    /// Files the link opens.
    pub file_count: usize,
    /// More files were inside than a link carries.
    pub truncated: bool,
}

/// The owner makes a link to one of their own videos.
#[tracing::instrument(skip_all)]
pub(crate) async fn share_create_handler<
    S: McpConnectionsService,
    Auth: QuewdAuthorizationService,
>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Json(request): Json<NewShare>,
) -> Result<Json<CreatedShare>, Error> {
    use sha2::{Digest, Sha256};
    let owner = user_key(&authorization);
    let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let (scope, title, file_ids, truncated) = match (&request.file_id, &request.folder_id) {
        (Some(file_id), None) => {
            owns(&state, &owner, file_id).await?;
            let title: Option<String> = sqlx::query_scalar(
                "SELECT COALESCE(metadata->'local'->>'name', metadata->>'name') FROM foreign_entity \
                 WHERE foreign_entity_source = $1 AND stored_for_id = $2 AND foreign_entity_id = $3",
            )
            .bind(SOURCE)
            .bind(&owner)
            .bind(foreign_id("file", file_id))
            .fetch_one(&state.db)
            .await
            .map_err(|_| Error::Failed)?;
            (
                "file",
                title.unwrap_or_default(),
                vec![file_id.clone()],
                false,
            )
        }
        (None, Some(folder_id)) => {
            let Some((name, files)) =
                crate::shelf::folder_files(&state.db, &owner, folder_id).await?
            else {
                return Err(Error::NotFound);
            };
            if files.is_empty() {
                return Err(Error::Invalid("this folder has no files to share"));
            }
            let limit = crate::inbound::SHARE_FILE_LIMIT;
            let truncated = files.len() > limit;
            let ids: Vec<String> = files.into_iter().take(limit).map(|f| f.id).collect();
            ("folder", name, ids, truncated)
        }
        _ => return Err(Error::Invalid("share one file or one folder")),
    };
    let file_count = file_ids.len();
    sqlx::query(
        "INSERT INTO quewd_share_link (token_sha256, scope, title, file_ids, owner_id) \
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(Sha256::digest(token.as_bytes()).to_vec())
    .bind(scope)
    .bind(title)
    .bind(&file_ids)
    .bind(&owner)
    .execute(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(Json(CreatedShare {
        token,
        file_count,
        truncated,
    }))
}

/// What a guest link points at; an unknown, expired or old-style link is a 404.
pub(crate) struct Guest {
    pub owner_id: String,
    pub file_id: String,
    pub approved_by: Option<String>,
    pub approved: bool,
}

pub(crate) async fn guest_link<S, Auth>(
    state: &QuewdRouterState<S, Auth>,
    token: &str,
) -> Result<Guest, Error> {
    use sha2::{Digest, Sha256};
    let row: Option<(String, String, Option<String>, bool)> = sqlx::query_as(
        "SELECT owner_id, file_ids[1], approved_by, approved_at IS NOT NULL FROM quewd_share_link \
         WHERE token_sha256 = $1 AND scope = 'file' AND owner_id IS NOT NULL \
         AND (expires_at IS NULL OR expires_at > now()) \
         AND EXISTS (SELECT 1 FROM foreign_entity f WHERE f.foreign_entity_source = 'quewd' \
           AND f.stored_for_id = quewd_share_link.owner_id AND f.foreign_entity_id = 'file:' || file_ids[1] \
           AND COALESCE(f.metadata->'local'->>'hidden', '') <> 'true')",
    )
    .bind(Sha256::digest(token.as_bytes()).to_vec())
    .fetch_optional(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    let (owner_id, file_id, approved_by, approved) = row.ok_or(Error::NotFound)?;
    // A link a client's portal opened closes once the file leaves that
    // client's folder, the client is archived, or the portal is turned off.
    if !crate::portal::review_still_open(&state.db, &Sha256::digest(token.as_bytes()), &file_id).await? {
        return Err(Error::NotFound);
    }
    Ok(Guest {
        owner_id,
        file_id,
        approved_by,
        approved,
    })
}

#[tracing::instrument(skip_all)]
pub(crate) async fn guest_list_handler<
    S: McpConnectionsService,
    Auth: QuewdAuthorizationService,
>(
    State(state): State<QuewdRouterState<S, Auth>>,
    Path(token): Path<String>,
) -> Result<Json<Vec<Comment>>, Error> {
    let guest = guest_link(&state, &token).await?;
    let rows = sqlx::query_as::<_, Comment>(&format!(
        "SELECT {COLUMNS} FROM quewd_review_comment WHERE owner_id = $1 AND file_id = $2 \
         ORDER BY at_seconds NULLS LAST, created_at LIMIT {MAX_PER_FILE}"
    ))
    .bind(&guest.owner_id)
    .bind(&guest.file_id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuestComment {
    pub name: String,
    pub at_seconds: Option<f64>,
    pub body: String,
}

fn clean_name(name: &str) -> Result<&str, Error> {
    let name = name.trim();
    if name.is_empty() {
        return Err(Error::Invalid("a name is needed"));
    }
    if name.chars().count() > MAX_NAME {
        return Err(Error::Invalid("that name is too long"));
    }
    Ok(name)
}

#[tracing::instrument(skip_all)]
pub(crate) async fn guest_add_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    Path(token): Path<String>,
    Json(request): Json<GuestComment>,
) -> Result<Json<Comment>, Error> {
    let name = clean_name(&request.name)?;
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
    let guest = guest_link(&state, &token).await?;
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM quewd_review_comment WHERE owner_id = $1 AND file_id = $2",
    )
    .bind(&guest.owner_id)
    .bind(&guest.file_id)
    .fetch_one(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    if count >= MAX_PER_FILE {
        return Err(Error::Invalid(
            "this video has the most comments it can hold",
        ));
    }
    let comment = sqlx::query_as::<_, Comment>(&format!(
        "INSERT INTO quewd_review_comment (id, owner_id, file_id, at_seconds, body, author_name) \
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING {COLUMNS}"
    ))
    .bind(Uuid::now_v7())
    .bind(&guest.owner_id)
    .bind(&guest.file_id)
    .bind(request.at_seconds)
    .bind(body)
    .bind(name)
    .fetch_one(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(Json(comment))
}

#[derive(Deserialize)]
pub struct Approval {
    pub name: String,
}

/// The first approval stands; a second one changes nothing.
#[tracing::instrument(skip_all)]
pub(crate) async fn guest_approve_handler<
    S: McpConnectionsService,
    Auth: QuewdAuthorizationService,
>(
    State(state): State<QuewdRouterState<S, Auth>>,
    Path(token): Path<String>,
    Json(request): Json<Approval>,
) -> Result<StatusCode, Error> {
    use sha2::{Digest, Sha256};
    let name = clean_name(&request.name)?;
    guest_link(&state, &token).await?;
    sqlx::query(
        "UPDATE quewd_share_link SET approved_at = now(), approved_by = $2 \
         WHERE token_sha256 = $1 AND approved_at IS NULL",
    )
    .bind(Sha256::digest(token.as_bytes()).to_vec())
    .bind(name)
    .execute(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(StatusCode::NO_CONTENT)
}
