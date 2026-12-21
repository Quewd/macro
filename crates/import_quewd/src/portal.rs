//! A client's portal: one private link per client (brand) that the owner sends.
//! The client opens it with no account and sees only the files in that
//! client's Assets folder (`Clients/<name>`) and the folders below it, grouped
//! by project, each opening the guest review page through a file-scope link in
//! `quewd_share_link`. Making a new link, or turning it off, closes the old
//! link and every review link it opened.

use crate::ids::{SOURCE, effective, foreign_id};
use crate::inbound::{Error, QuewdRouterState, user_key};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use connectors::McpConnectionsService;
use quewd_authorization::{QuewdAuthorizationExtractor, QuewdAuthorizationService, UserOrInternal};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use uuid::Uuid;

/// Most files a portal lists; a huge client folder still answers quickly.
pub const PORTAL_FILE_LIMIT: usize = 500;

fn digest(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

fn new_token() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

/// The review link a portal opens for one file: derived from the portal's own
/// secret, so opening the same file twice reuses one link (and its approval).
pub fn review_token(portal_token: &str, file_id: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"quewd-portal-review:");
    hasher.update(portal_token.as_bytes());
    hasher.update(b":");
    hasher.update(file_id.as_bytes());
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn norm(name: &str) -> String {
    name.trim().to_lowercase()
}

/// The client's Assets folder: a folder directly inside the top folder
/// "Clients" named like the brand (its name, else its slug), case and outer
/// spaces ignored. `folders` are `(id, path)` as the person sees them.
pub fn client_folder<'a>(
    name: &str,
    slug: Option<&str>,
    folders: &'a [(String, String)],
) -> Option<&'a str> {
    let under_clients = |path: &str| -> Option<String> {
        let (top, rest) = path.split_once('/')?;
        (norm(top) == "clients" && !rest.contains('/')).then(|| norm(rest))
    };
    let wanted = [Some(norm(name)), slug.map(norm)];
    for want in wanted.into_iter().flatten() {
        if want.is_empty() {
            continue;
        }
        let mut hits: Vec<&(String, String)> = folders
            .iter()
            .filter(|(_, path)| under_clients(path).as_deref() == Some(want.as_str()))
            .collect();
        // Twins of one name: the lowest id, so the answer never flips.
        hits.sort_by(|a, b| a.0.cmp(&b.0));
        if let Some((id, _)) = hits.first() {
            return Some(id.as_str());
        }
    }
    None
}

/// The brand row the owner sees: `(name, slug)`, or `None` when it is not theirs.
async fn brand_of(
    db: &sqlx::PgPool,
    owner: &str,
    brand_id: &str,
) -> Result<Option<(String, Option<String>)>, Error> {
    let row: Option<(Value,)> = sqlx::query_as(
        "SELECT metadata FROM foreign_entity WHERE foreign_entity_source = $1 AND stored_for_id = $2 \
         AND stored_for_auth_entity = 'user' AND foreign_entity_id = $3",
    )
    .bind(SOURCE)
    .bind(owner)
    .bind(foreign_id("brand", brand_id))
    .fetch_optional(db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(row.map(|(meta,)| {
        let seen = effective(&meta);
        (
            seen["name"].as_str().unwrap_or(brand_id).to_owned(),
            seen["slug"].as_str().map(str::to_owned),
        )
    }))
}

/// The owner's folders directly inside "Clients", as `(id, path)`.
async fn client_folders(db: &sqlx::PgPool, owner: &str) -> Result<Vec<(String, String)>, Error> {
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT substr(f.foreign_entity_id, 8), COALESCE(f.metadata->'local'->>'path', f.metadata->>'path', '') \
         FROM foreign_entity f WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 \
         AND f.stored_for_auth_entity = 'user' AND f.foreign_entity_id LIKE 'folder:%' \
         AND COALESCE(f.metadata->'local'->>'hidden', '') <> 'true' \
         AND lower(COALESCE(f.metadata->'local'->>'path', f.metadata->>'path', '')) LIKE 'clients/%'",
    )
    .bind(SOURCE)
    .bind(owner)
    .fetch_all(db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(rows)
}

/// The brand's project names (quewd.com's projects of that brand).
async fn project_names(db: &sqlx::PgPool, owner: &str, brand_id: &str) -> Result<Vec<String>, Error> {
    let rows: Vec<(Option<String>,)> = sqlx::query_as(
        "SELECT COALESCE(metadata->'local'->>'name', metadata->>'name') FROM foreign_entity \
         WHERE foreign_entity_source = $1 AND stored_for_id = $2 AND stored_for_auth_entity = 'user' \
         AND foreign_entity_id LIKE 'project:%' AND metadata->>'brandId' = $3",
    )
    .bind(SOURCE)
    .bind(owner)
    .bind(brand_id)
    .fetch_all(db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(rows.into_iter().filter_map(|(n,)| n).collect())
}

/// What a live portal link points at.
struct Portal {
    owner_id: String,
    brand_id: String,
}

async fn live_portal(db: &sqlx::PgPool, token: &str) -> Result<Portal, Error> {
    let row: Option<(String, String)> = sqlx::query_as(
        "SELECT owner_id, brand_id FROM quewd_portal_link WHERE token_sha256 = $1 AND revoked_at IS NULL",
    )
    .bind(digest(token))
    .fetch_optional(db)
    .await
    .map_err(|_| Error::Failed)?;
    let (owner_id, brand_id) = row.ok_or(Error::NotFound)?;
    Ok(Portal { owner_id, brand_id })
}

/// The files a portal may show: those inside the client's folder, by name.
async fn portal_files(
    db: &sqlx::PgPool,
    portal: &Portal,
) -> Result<(String, Vec<crate::shelf::FolderFile>, bool), Error> {
    let (name, slug) = brand_of(db, &portal.owner_id, &portal.brand_id)
        .await?
        .ok_or(Error::NotFound)?;
    let folders = client_folders(db, &portal.owner_id).await?;
    let Some(folder) = client_folder(&name, slug.as_deref(), &folders) else {
        return Ok((name, Vec::new(), false));
    };
    let files = crate::shelf::folder_files(db, &portal.owner_id, folder)
        .await?
        .map(|(_, files)| files)
        .unwrap_or_default();
    Ok((name, files, true))
}

// ---- The owner ----

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrandRequest {
    pub brand_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedPortal {
    /// Shown once: only its hash is kept.
    pub token: String,
    /// Whether an Assets folder `Clients/<name>` was found for this client.
    pub has_folder: bool,
}

/// The owner makes (or replaces) the portal link of one of their clients.
#[tracing::instrument(skip_all)]
pub(crate) async fn create_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Json(request): Json<BrandRequest>,
) -> Result<Json<CreatedPortal>, Error> {
    let owner = user_key(&authorization);
    let (name, slug) = brand_of(&state.db, &owner, &request.brand_id)
        .await?
        .ok_or(Error::NotFound)?;
    let folders = client_folders(&state.db, &owner).await?;
    let has_folder = client_folder(&name, slug.as_deref(), &folders).is_some();
    let token = new_token();
    let mut tx = state.db.begin().await.map_err(|_| Error::Failed)?;
    revoke(&mut tx, &owner, &request.brand_id).await?;
    sqlx::query(
        "INSERT INTO quewd_portal_link (token_sha256, owner_id, brand_id) VALUES ($1, $2, $3)",
    )
    .bind(digest(&token))
    .bind(&owner)
    .bind(&request.brand_id)
    .execute(&mut *tx)
    .await
    .map_err(|_| Error::Failed)?;
    tx.commit().await.map_err(|_| Error::Failed)?;
    Ok(Json(CreatedPortal { token, has_folder }))
}

/// Closes the live portal of one client and every review link it opened.
async fn revoke(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    owner: &str,
    brand_id: &str,
) -> Result<u64, Error> {
    let closed: Vec<(Vec<u8>,)> = sqlx::query_as(
        "UPDATE quewd_portal_link SET revoked_at = now() \
         WHERE owner_id = $1 AND brand_id = $2 AND revoked_at IS NULL RETURNING token_sha256",
    )
    .bind(owner)
    .bind(brand_id)
    .fetch_all(&mut **tx)
    .await
    .map_err(|_| Error::Failed)?;
    let hashes: Vec<Vec<u8>> = closed.into_iter().map(|(h,)| h).collect();
    if !hashes.is_empty() {
        sqlx::query(
            "UPDATE quewd_share_link SET expires_at = now() WHERE token_sha256 IN \
             (SELECT share_sha256 FROM quewd_portal_review WHERE portal_sha256 = ANY($1)) \
             AND (expires_at IS NULL OR expires_at > now())",
        )
        .bind(&hashes)
        .execute(&mut **tx)
        .await
        .map_err(|_| Error::Failed)?;
    }
    Ok(hashes.len() as u64)
}

/// The owner turns a client's portal off.
#[tracing::instrument(skip_all)]
pub(crate) async fn revoke_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Path(brand_id): Path<String>,
) -> Result<StatusCode, Error> {
    let owner = user_key(&authorization);
    let mut tx = state.db.begin().await.map_err(|_| Error::Failed)?;
    revoke(&mut tx, &owner, &brand_id).await?;
    tx.commit().await.map_err(|_| Error::Failed)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusQuery {
    pub brand_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortalStatus {
    /// A live link exists (its token cannot be shown again).
    pub live: bool,
    /// Seconds since 1970 when the live link was made.
    pub created_at: Option<i64>,
}

/// Whether one of the owner's clients has a live portal link.
#[tracing::instrument(skip_all)]
pub(crate) async fn status_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Query(q): Query<StatusQuery>,
) -> Result<Json<PortalStatus>, Error> {
    let owner = user_key(&authorization);
    let at: Option<(i64,)> = sqlx::query_as(
        "SELECT extract(epoch FROM created_at)::bigint FROM quewd_portal_link \
         WHERE owner_id = $1 AND brand_id = $2 AND revoked_at IS NULL",
    )
    .bind(&owner)
    .bind(&q.brand_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(Json(PortalStatus {
        live: at.is_some(),
        created_at: at.map(|(t,)| t),
    }))
}

// ---- The client (no account) ----

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PortalFile {
    pub id: String,
    pub name: String,
    pub size: u64,
    /// `approved` once the client approved it on its review page, else `toReview`.
    pub status: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortalProject {
    pub name: String,
    pub files: Vec<PortalFile>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortalView {
    pub client: String,
    pub projects: Vec<PortalProject>,
    /// Files directly in the client's folder, in no project.
    pub files: Vec<PortalFile>,
    /// More files were inside than a portal lists.
    pub truncated: bool,
}

/// Groups a client's files into projects: the first folder below the client's
/// folder is the project; the brand's own projects show even when empty.
pub fn group(
    files: Vec<(String, PortalFile)>,
    projects: &[String],
) -> (Vec<PortalProject>, Vec<PortalFile>) {
    let mut by_project: BTreeMap<String, PortalProject> = BTreeMap::new();
    for name in projects {
        by_project
            .entry(norm(name))
            .or_insert_with(|| PortalProject {
                name: name.trim().to_owned(),
                files: Vec::new(),
            });
    }
    let mut loose = Vec::new();
    for (inside, file) in files {
        let top = inside.split('/').next().unwrap_or_default().trim();
        if top.is_empty() {
            loose.push(file);
            continue;
        }
        by_project
            .entry(norm(top))
            .or_insert_with(|| PortalProject {
                name: top.to_owned(),
                files: Vec::new(),
            })
            .files
            .push(file);
    }
    let mut out: Vec<PortalProject> = by_project.into_values().collect();
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    (out, loose)
}

/// `GET /quewd/portal/{token}`: what the client sees. Public.
#[tracing::instrument(skip_all, fields(files = tracing::field::Empty))]
pub(crate) async fn view_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    Path(token): Path<String>,
) -> Result<Json<PortalView>, Error> {
    let portal = live_portal(&state.db, &token).await?;
    let (client, files, _) = portal_files(&state.db, &portal).await?;
    let truncated = files.len() > PORTAL_FILE_LIMIT;
    let files: Vec<_> = files.into_iter().take(PORTAL_FILE_LIMIT).collect();
    tracing::Span::current().record("files", files.len());
    let ids: Vec<String> = files.iter().map(|f| f.id.clone()).collect();
    let approved: BTreeSet<String> = sqlx::query_as::<_, (String,)>(
        "SELECT DISTINCT file_ids[1] FROM quewd_share_link WHERE owner_id = $1 AND scope = 'file' \
         AND approved_at IS NOT NULL AND file_ids[1] = ANY($2)",
    )
    .bind(&portal.owner_id)
    .bind(&ids)
    .fetch_all(&state.db)
    .await
    .map_err(|_| Error::Failed)?
    .into_iter()
    .map(|(id,)| id)
    .collect();
    let projects = project_names(&state.db, &portal.owner_id, &portal.brand_id).await?;
    let rows = files
        .into_iter()
        .map(|f| {
            let status = if approved.contains(&f.id) {
                "approved"
            } else {
                "toReview"
            };
            (
                f.inside,
                PortalFile {
                    id: f.id,
                    name: f.name,
                    size: f.size,
                    status,
                },
            )
        })
        .collect();
    let (projects, files) = group(rows, &projects);
    Ok(Json(PortalView {
        client,
        projects,
        files,
        truncated,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenRequest {
    pub file_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedReview {
    /// The guest review link's token (`/share/<token>`).
    pub token: String,
}

/// `POST /quewd/portal/{token}/review`: the review link of one of the client's
/// files, made on first open. Public; refuses any file outside the client's folder.
#[tracing::instrument(skip_all)]
pub(crate) async fn open_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    Path(token): Path<String>,
    Json(request): Json<OpenRequest>,
) -> Result<Json<OpenedReview>, Error> {
    let portal = live_portal(&state.db, &token).await?;
    let (_, files, _) = portal_files(&state.db, &portal).await?;
    let Some(file) = files.iter().find(|f| f.id == request.file_id) else {
        return Err(Error::NotFound);
    };
    let review = review_token(&token, &file.id);
    let review_hash = digest(&review);
    let mut tx = state.db.begin().await.map_err(|_| Error::Failed)?;
    sqlx::query(
        "INSERT INTO quewd_share_link (token_sha256, scope, title, file_ids, owner_id) \
         VALUES ($1, 'file', $2, $3, $4) ON CONFLICT (token_sha256) DO NOTHING",
    )
    .bind(&review_hash)
    .bind(&file.name)
    .bind(vec![file.id.clone()])
    .bind(&portal.owner_id)
    .execute(&mut *tx)
    .await
    .map_err(|_| Error::Failed)?;
    sqlx::query(
        "INSERT INTO quewd_portal_review (portal_sha256, share_sha256) VALUES ($1, $2) \
         ON CONFLICT DO NOTHING",
    )
    .bind(digest(&token))
    .bind(&review_hash)
    .execute(&mut *tx)
    .await
    .map_err(|_| Error::Failed)?;
    tx.commit().await.map_err(|_| Error::Failed)?;
    Ok(Json(OpenedReview { token: review }))
}

#[cfg(test)]
mod test;
