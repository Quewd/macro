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
use quewd_authorization::{
    OptionalQuewdAuthorizationExtractor, QuewdAuthorizationExtractor, QuewdAuthorizationService,
    UserOrInternal,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Most comments kept per file; a runaway client cannot fill the table.
const MAX_PER_FILE: i64 = 500;
const MAX_BODY: usize = 2000;
/// Requests for revisions one link takes before it refuses more.
const MAX_REVISIONS_PER_LINK: i64 = 50;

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
    .map_err(|error| {
        tracing::error!(error = ?error, "review comments lookup failed");
        Error::Failed
    })?;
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
    pub link_sha256: Vec<u8>,
    pub owner_id: String,
    pub file_id: String,
    pub approved_by: Option<String>,
    pub approved: bool,
    /// What the client said when approving, if anything.
    pub approval_note: Option<String>,
    /// The newest request for revisions on this link, if any.
    pub revisions: Option<RevisionRequest>,
    /// How many times revisions were asked for on this link.
    pub revision_rounds: i64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RevisionRequest {
    pub name: String,
    pub note: String,
    /// Seconds since 1970.
    pub at: f64,
}

pub(crate) fn token_digest(token: &str) -> Vec<u8> {
    use sha2::{Digest, Sha256};
    Sha256::digest(token.as_bytes()).to_vec()
}

pub(crate) async fn guest_link<S, Auth>(
    state: &QuewdRouterState<S, Auth>,
    token: &str,
) -> Result<Guest, Error> {
    let digest = token_digest(token);
    let row: Option<(String, String, Option<String>, bool)> = sqlx::query_as(
        "SELECT owner_id, file_ids[1], approved_by, approved_at IS NOT NULL FROM quewd_share_link \
         WHERE token_sha256 = $1 AND scope = 'file' AND owner_id IS NOT NULL \
         AND (expires_at IS NULL OR expires_at > now()) \
         AND EXISTS (SELECT 1 FROM foreign_entity f WHERE f.foreign_entity_source = 'quewd' \
           AND f.stored_for_id = quewd_share_link.owner_id AND f.foreign_entity_id = 'file:' || file_ids[1] \
           AND COALESCE(f.metadata->'local'->>'hidden', '') <> 'true')",
    )
    .bind(&digest)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    let (owner_id, file_id, approved_by, approved) = row.ok_or(Error::NotFound)?;
    // A link a client's portal opened closes once the file leaves that
    // client's folder, the client is archived, or the portal is turned off.
    if !crate::portal::review_still_open(&state.db, &digest, &file_id).await? {
        return Err(Error::NotFound);
    }
    // One row: the newest request for revisions, with how many there were.
    let newest: Option<(i64, String, String, f64)> = sqlx::query_as(
        "SELECT count(*) OVER (), name, note, EXTRACT(EPOCH FROM created_at)::float8 \
         FROM quewd_review_decision WHERE link_sha256 = $1 AND decision = 'revisions' \
         ORDER BY created_at DESC LIMIT 1",
    )
    .bind(&digest)
    .fetch_optional(&state.db)
    .await
    .map_err(|error| {
        tracing::error!(error = ?error, "share revisions lookup failed");
        Error::Failed
    })?;
    let revision_rounds = newest.as_ref().map_or(0, |(count, ..)| *count);
    let revisions = newest.map(|(_, name, note, at)| RevisionRequest { name, note, at });
    let approval_note: Option<String> = if approved {
        sqlx::query_scalar(
            "SELECT note FROM quewd_review_decision WHERE link_sha256 = $1 AND decision = 'approved'",
        )
        .bind(&digest)
        .fetch_optional(&state.db)
        .await
        .map_err(|error| {
            tracing::error!(error = ?error, "share approval lookup failed");
            Error::Failed
        })?
        .flatten()
    } else {
        None
    };
    Ok(Guest {
        link_sha256: digest,
        owner_id,
        file_id,
        approved_by,
        approved,
        approval_note,
        revisions,
        revision_rounds,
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
    .map_err(|error| {
        tracing::error!(error = ?error, "share comments lookup failed");
        Error::Failed
    })?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuestComment {
    pub name: String,
    pub at_seconds: Option<f64>,
    pub body: String,
}

pub(crate) fn clean_name(name: &str) -> Result<&str, Error> {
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

// ---- Decisions: approve (final) or request revisions (with a note) ----

/// What a guest decides on the video a link opens.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Decision {
    Approved,
    Revisions,
}

impl Decision {
    /// The stored form (`quewd_review_decision.decision`).
    pub fn as_str(self) -> &'static str {
        match self {
            Decision::Approved => "approved",
            Decision::Revisions => "revisions",
        }
    }
}

/// What a decision does to a link, given whether it is already approved.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Outcome {
    /// Record it, with its trimmed note (if any).
    Record(Option<String>),
    /// A second approval: the first one stands; nothing changes.
    AlreadyApproved,
}

/// The rules every decision follows. Approval is final: once approved, a
/// request for revisions is refused. A request for revisions needs a note
/// that says what to change; an approval's note is optional.
pub(crate) fn decide(
    approved: bool,
    decision: Decision,
    note: Option<&str>,
) -> Result<Outcome, Error> {
    let note = note.map(str::trim).filter(|n| !n.is_empty());
    if let Some(n) = note {
        if n.chars().count() > MAX_BODY {
            return Err(Error::Invalid("that note is too long"));
        }
    }
    match (approved, decision) {
        (true, Decision::Approved) => Ok(Outcome::AlreadyApproved),
        (true, Decision::Revisions) => Err(Error::Decided),
        (false, Decision::Revisions) if note.is_none() => {
            Err(Error::Invalid("say what should change"))
        }
        (false, _) => Ok(Outcome::Record(note.map(str::to_owned))),
    }
}

/// Who may download the file a link opens: anyone once the client approved,
/// and before that only the people who already have the file (its owner).
pub(crate) fn can_download(approved: bool, member: bool) -> bool {
    approved || member
}

#[derive(Deserialize)]
pub struct DecisionRequest {
    pub name: String,
    pub note: Option<String>,
}

async fn record<S, Auth>(
    state: &QuewdRouterState<S, Auth>,
    token: &str,
    decision: Decision,
    request: &DecisionRequest,
) -> Result<(), Error> {
    let name = clean_name(&request.name)?;
    let guest = guest_link(state, token).await?;
    let failed = |error: sqlx::Error| {
        tracing::error!(error = ?error, "review decision failed");
        Error::Failed
    };
    let mut tx = state.db.begin().await.map_err(failed)?;
    // Lock the link: a request for revisions racing an approval waits for it
    // and then sees it, so it can never land after the approval.
    let approved: bool = sqlx::query_scalar(
        "SELECT approved_at IS NOT NULL FROM quewd_share_link WHERE token_sha256 = $1 FOR UPDATE",
    )
    .bind(&guest.link_sha256)
    .fetch_optional(&mut *tx)
    .await
    .map_err(failed)?
    .ok_or(Error::NotFound)?;
    let note = match decide(approved, decision, request.note.as_deref())? {
        Outcome::AlreadyApproved => return Ok(()),
        Outcome::Record(note) => note,
    };
    if decision == Decision::Revisions {
        let rounds: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM quewd_review_decision WHERE link_sha256 = $1 AND decision = 'revisions'",
        )
        .bind(&guest.link_sha256)
        .fetch_one(&mut *tx)
        .await
        .map_err(failed)?;
        if rounds >= MAX_REVISIONS_PER_LINK {
            return Err(Error::Invalid(
                "this link has had the most revision requests it can take",
            ));
        }
    }
    sqlx::query(
        "INSERT INTO quewd_review_decision (id, link_sha256, owner_id, file_id, decision, name, note) \
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(Uuid::now_v7())
    .bind(&guest.link_sha256)
    .bind(&guest.owner_id)
    .bind(&guest.file_id)
    .bind(decision.as_str())
    .bind(name)
    .bind(note)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    if decision == Decision::Approved {
        sqlx::query(
            "UPDATE quewd_share_link SET approved_at = now(), approved_by = $2 WHERE token_sha256 = $1",
        )
        .bind(&guest.link_sha256)
        .bind(name)
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    }
    tx.commit().await.map_err(failed)?;
    Ok(())
}

/// The first approval stands; a second one changes nothing.
#[tracing::instrument(skip_all)]
pub(crate) async fn guest_approve_handler<
    S: McpConnectionsService,
    Auth: QuewdAuthorizationService,
>(
    State(state): State<QuewdRouterState<S, Auth>>,
    Path(token): Path<String>,
    Json(request): Json<DecisionRequest>,
) -> Result<StatusCode, Error> {
    record(&state, &token, Decision::Approved, &request).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The guest asks for changes, saying what; refused once approved.
#[tracing::instrument(skip_all)]
pub(crate) async fn guest_revise_handler<
    S: McpConnectionsService,
    Auth: QuewdAuthorizationService,
>(
    State(state): State<QuewdRouterState<S, Auth>>,
    Path(token): Path<String>,
    Json(request): Json<DecisionRequest>,
) -> Result<StatusCode, Error> {
    record(&state, &token, Decision::Revisions, &request).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Access {
    /// The caller already has the file (signed in as its owner).
    pub member: bool,
    pub can_download: bool,
}

fn caller<Auth: QuewdAuthorizationService>(
    authorization: &OptionalQuewdAuthorizationExtractor<Auth, UserOrInternal>,
) -> Option<String> {
    authorization
        .authorization
        .as_ref()
        .map(|a| a.user.macro_user_id.as_ref().to_owned())
}

/// What the person holding the link may do beyond watching and commenting.
#[tracing::instrument(skip_all)]
pub(crate) async fn guest_access_handler<
    S: McpConnectionsService,
    Auth: QuewdAuthorizationService,
>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: OptionalQuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Path(token): Path<String>,
) -> Result<axum::response::Response, Error> {
    use axum::response::IntoResponse as _;
    let guest = guest_link(&state, &token).await?;
    let member = caller(&authorization).is_some_and(|me| me == guest.owner_id);
    Ok((
        [("cache-control", "no-store")],
        Json(Access {
            member,
            can_download: can_download(guest.approved, member),
        }),
    )
        .into_response())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadLink {
    /// Short-lived.
    pub url: String,
    /// The file's name, for saving it.
    pub name: String,
    /// The link itself makes the browser save the file. When it does not (no
    /// R2 settings: the link comes through the owner's Quewd connection), the
    /// page fetches it and saves it under `name`.
    pub attachment: bool,
}

/// A download link for the video, only once the client approved it (or for
/// its owner). Before that the answer is 403 and no link is made.
#[tracing::instrument(skip_all)]
pub(crate) async fn guest_download_handler<
    S: McpConnectionsService,
    Auth: QuewdAuthorizationService,
>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: OptionalQuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Path(token): Path<String>,
) -> Result<axum::response::Response, Error> {
    use axum::response::IntoResponse as _;
    let guest = guest_link(&state, &token).await?;
    let member = caller(&authorization).is_some_and(|me| me == guest.owner_id);
    if !can_download(guest.approved, member) {
        return Err(Error::Locked);
    }
    let metadata: serde_json::Value = sqlx::query_scalar(
        "SELECT metadata FROM foreign_entity WHERE foreign_entity_source = $1 \
         AND stored_for_id = $2 AND stored_for_auth_entity = 'user' AND foreign_entity_id = $3 \
         ORDER BY id LIMIT 1",
    )
    .bind(SOURCE)
    .bind(&guest.owner_id)
    .bind(foreign_id("file", &guest.file_id))
    .fetch_optional(&state.db)
    .await
    .map_err(|error| {
        tracing::error!(error = ?error, "share download lookup failed");
        Error::Failed
    })?
    .ok_or(Error::NotFound)?;
    let name = metadata["name"].as_str().unwrap_or("video").to_owned();
    let (url, attachment) = match state.media.as_ref().filter(|_| metadata["key"].is_string()) {
        Some(media) => (media.sign_download(&metadata, &name).await, true),
        None => (
            crate::inbound::sign_through_connection(&state, &guest.owner_id, &guest.file_id)
                .await?,
            false,
        ),
    };
    let url = url.ok_or(Error::NotStored)?;
    Ok((
        [("cache-control", "no-store")],
        Json(DownloadLink {
            url,
            name,
            attachment,
        }),
    )
        .into_response())
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct DecisionRow {
    pub decision: String,
    pub name: String,
    pub note: Option<String>,
    /// Seconds since 1970.
    pub created_at: f64,
}

/// Every decision guests made on the owner's file, newest first.
#[tracing::instrument(skip_all)]
pub(crate) async fn decisions_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Query(q): Query<ListQuery>,
) -> Result<Json<Vec<DecisionRow>>, Error> {
    let owner = user_key(&authorization);
    owns(&state, &owner, &q.file_id).await?;
    let rows = sqlx::query_as::<_, DecisionRow>(
        "SELECT decision, name, note, EXTRACT(EPOCH FROM created_at)::float8 AS created_at \
         FROM quewd_review_decision WHERE owner_id = $1 AND file_id = $2 \
         ORDER BY created_at DESC LIMIT 100",
    )
    .bind(&owner)
    .bind(&q.file_id)
    .fetch_all(&state.db)
    .await
    .map_err(|error| {
        tracing::error!(error = ?error, "review decisions lookup failed");
        Error::Failed
    })?;
    Ok(Json(rows))
}

#[cfg(test)]
mod test;
