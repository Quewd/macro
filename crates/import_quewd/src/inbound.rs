//! `/quewd/sync` and `/quewd/items`: the app's own routes over the link rows.
//! The signed-in person's own Quewd connection is the only way in; rows are
//! filed under their user id. Nothing here writes to quewd.com.

use crate::ids::SOURCE;
use crate::mcp::McpQuewdSource;
use crate::pg::PgLinkStore;
use crate::reader::QuewdReader;
use crate::source::SourceError;
use crate::sync::{SyncError, sync_once};
use axum::{
    Json, Router,
    extract::{FromRef, Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{delete, get, post},
};
use connectors::McpConnectionsService;
use quewd_authorization::{
    QuewdAuthorizationExtractor, QuewdAuthorizationService, QuewdAuthorizationState, UserOrInternal,
};
use quewd_user_id::cowlike::CowLike as _;
use quewd_user_id::user_id::QuewdUserIdStr;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::PgPool;
use std::sync::Arc;

/// What the routes run on.
pub struct QuewdRouterState<S, Auth> {
    pub connections: Arc<S>,
    pub db: PgPool,
    pub authorization_state: QuewdAuthorizationState<Auth>,
    /// Signs imported files from R2; `None` when the R2 settings are unset.
    pub media: Option<crate::media::MediaSigner>,
}

impl<S, Auth> Clone for QuewdRouterState<S, Auth> {
    fn clone(&self) -> Self {
        Self {
            connections: self.connections.clone(),
            db: self.db.clone(),
            authorization_state: self.authorization_state.clone(),
            media: self.media.clone(),
        }
    }
}

impl<S, Auth> FromRef<QuewdRouterState<S, Auth>> for QuewdAuthorizationState<Auth> {
    fn from_ref(state: &QuewdRouterState<S, Auth>) -> Self {
        state.authorization_state.clone()
    }
}

/// The routes, mounted by the service next to `/connectors`.
pub fn quewd_router<S, Auth, Global>(state: QuewdRouterState<S, Auth>) -> Router<Global>
where
    S: McpConnectionsService,
    Auth: QuewdAuthorizationService,
    Global: Send + Sync,
{
    Router::new()
        .route("/quewd/sync", post(sync_handler::<S, Auth>))
        .route("/quewd/items", get(items_handler::<S, Auth>))
        .route("/quewd/file-url", get(file_url_handler::<S, Auth>))
        .route(
            "/quewd/order-file-url",
            get(order_file_url_handler::<S, Auth>),
        )
        .route("/quewd/share/{token}", get(share_handler::<S, Auth>))
        .route(
            "/quewd/search",
            get(crate::drive::search_handler::<S, Auth>),
        )
        .route(
            "/quewd/starred",
            get(crate::shelf::starred_handler::<S, Auth>),
        )
        .route("/quewd/trash", get(crate::shelf::trash_handler::<S, Auth>))
        .route(
            "/quewd/folder-zip",
            get(crate::shelf::folder_zip_handler::<S, Auth>),
        )
        .route(
            "/quewd/items/edit",
            post(crate::drive::edit_handler::<S, Auth>),
        )
        .route(
            "/quewd/review-comments",
            get(crate::review::list_handler::<S, Auth>).post(crate::review::add_handler::<S, Auth>),
        )
        .route(
            "/quewd/review-shares",
            post(crate::review::share_create_handler::<S, Auth>),
        )
        .route(
            "/quewd/share/{token}/comments",
            get(crate::review::guest_list_handler::<S, Auth>)
                .post(crate::review::guest_add_handler::<S, Auth>),
        )
        .route(
            "/quewd/share/{token}/approve",
            post(crate::review::guest_approve_handler::<S, Auth>),
        )
        .route(
            "/quewd/share/{token}/revisions",
            post(crate::review::guest_revise_handler::<S, Auth>),
        )
        .route(
            "/quewd/share/{token}/access",
            get(crate::review::guest_access_handler::<S, Auth>),
        )
        .route(
            "/quewd/share/{token}/download",
            get(crate::review::guest_download_handler::<S, Auth>),
        )
        .route(
            "/quewd/review-decisions",
            get(crate::review::decisions_handler::<S, Auth>),
        )
        .route(
            "/quewd/review-comments/{id}",
            delete(crate::review::delete_handler::<S, Auth>),
        )
        .route(
            "/quewd/portal-links",
            get(crate::portal::status_handler::<S, Auth>)
                .post(crate::portal::create_handler::<S, Auth>),
        )
        .route(
            "/quewd/portal-links/{brand_id}",
            delete(crate::portal::revoke_handler::<S, Auth>),
        )
        .route(
            "/quewd/portal/{token}",
            get(crate::portal::view_handler::<S, Auth>),
        )
        .route(
            "/quewd/portal/{token}/review",
            post(crate::portal::open_handler::<S, Auth>),
        )
        .route(
            "/quewd/folders",
            post(crate::drive::new_folder_handler::<S, Auth>),
        )
        .with_state(state)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncResponse {
    pub created: usize,
    pub updated: usize,
    pub unchanged: usize,
    pub removed: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemsQuery {
    /// brand | project | folder | file | task
    pub kind: String,
    /// With `kind=file`: only the files shown in this folder.
    pub folder_id: Option<String>,
    /// With `kind=file`: only the files in no folder, or in one that is not listed.
    #[serde(default)]
    pub loose: bool,
}

/// What a file row holds that the app never reads. Left out of the answer: at
/// 113,000 files they were more than half of 50 MB.
pub(crate) const FILE_FIELDS_NOT_SENT: [&str; 5] = ["bucket", "key", "linked", "org", "projectId"];

#[derive(Serialize)]
pub struct ItemsResponse {
    pub items: Vec<ItemResponse>,
    /// Whether `items` is only the place asked for (`folder_id` or `loose`).
    /// Servers from before those parameters never say so and send every file.
    pub scoped: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemResponse {
    pub quewd_id: String,
    pub kind: String,
    pub metadata: Value,
}

pub(crate) enum Error {
    NotConnected,
    Busy,
    Failed,
    BadKind,
    NotStored,
    /// The request itself is wrong (an empty name, a folder into itself).
    Invalid(&'static str),
    /// Not one of the caller's own files or folders.
    NotFound,
    /// Another folder already has that place; nothing was changed.
    Taken,
    /// The request clashes with what is there; says what to fix.
    Conflict(&'static str),
    /// A folder zip over the file or size cap.
    TooBig,
    /// A download asked for before the client approved the video.
    Locked,
    /// A decision on a video that is already approved.
    Decided,
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let (code, text) = match self {
            Error::NotConnected => (StatusCode::CONFLICT, "quewd is not connected"),
            Error::Busy => (
                StatusCode::TOO_MANY_REQUESTS,
                "quewd is rate limiting; try again shortly",
            ),
            Error::Failed => (
                StatusCode::BAD_GATEWAY,
                "quewd could not be read; nothing was changed",
            ),
            Error::BadKind => (StatusCode::BAD_REQUEST, "unknown kind"),
            Error::NotStored => (StatusCode::NOT_FOUND, "this file has no stored copy"),
            Error::Invalid(why) => (StatusCode::BAD_REQUEST, why),
            Error::NotFound => (StatusCode::NOT_FOUND, "not found"),
            Error::TooBig => (
                StatusCode::PAYLOAD_TOO_LARGE,
                "this folder is over 200 files or 500 MB: download a subfolder instead",
            ),
            Error::Conflict(why) => (StatusCode::CONFLICT, why),
            Error::Locked => (
                StatusCode::FORBIDDEN,
                "the client has not approved this video yet",
            ),
            Error::Decided => (StatusCode::CONFLICT, "this video is already approved"),
            Error::Taken => (
                StatusCode::CONFLICT,
                "a folder with that name is already there; nothing was changed",
            ),
        };
        (code, text).into_response()
    }
}

pub(crate) fn user_key<Auth: QuewdAuthorizationService>(
    a: &QuewdAuthorizationExtractor<Auth, UserOrInternal>,
) -> String {
    a.authorization.user.macro_user_id.as_ref().to_owned()
}

#[tracing::instrument(skip_all)]
async fn sync_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
) -> Result<Json<SyncResponse>, Error> {
    let user = authorization.authorization.user.macro_user_id.clone();
    let owner = user_key(&authorization);
    let reader = QuewdReader::new(McpQuewdSource::new(state.connections.clone(), user));
    let store = PgLinkStore::new(state.db.clone());
    match sync_once(&reader, &store, &owner).await {
        Ok(r) => Ok(Json(SyncResponse {
            created: r.created,
            updated: r.updated,
            unchanged: r.unchanged,
            removed: r.removed,
        })),
        Err(SyncError::Source(SourceError::NotConnected)) => Err(Error::NotConnected),
        Err(SyncError::Source(SourceError::RateLimited)) => Err(Error::Busy),
        Err(error) => {
            tracing::warn!(error = %error, "quewd sync stopped; no rows changed");
            Err(Error::Failed)
        }
    }
}

#[tracing::instrument(skip_all)]
async fn items_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Query(q): Query<ItemsQuery>,
) -> Result<Json<ItemsResponse>, Error> {
    if !matches!(
        q.kind.as_str(),
        "brand" | "project" | "folder" | "file" | "task"
    ) {
        return Err(Error::BadKind);
    }
    let files = q.kind == "file";
    let scoped = files && (q.loose || q.folder_id.is_some());
    let not_sent: Vec<String> = FILE_FIELDS_NOT_SENT
        .iter()
        .filter(|_| files)
        .map(|field| field.to_string())
        .collect();
    // The person's own edits count: a moved file is listed in its new folder.
    let rows: Vec<(String, Value)> = sqlx::query_as(
        r#"SELECT f.foreign_entity_id, CASE WHEN jsonb_typeof(f.metadata) = 'object' THEN (f.metadata - $4::text[]) || jsonb_build_object('importedAt', f.created_at) ELSE f.metadata END
         FROM foreign_entity f
         WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user'
         AND f.foreign_entity_id LIKE $3
         AND COALESCE(f.metadata->'local'->>'hidden', '') <> 'true'
         AND ($5::text IS NULL OR COALESCE(f.metadata->'local'->>'folderId', f.metadata->>'folderId') = $5)
         AND (NOT $6 OR NOT EXISTS (
             SELECT 1 FROM foreign_entity d
             WHERE d.foreign_entity_source = $1 AND d.stored_for_id = $2 AND d.stored_for_auth_entity = 'user'
             AND d.foreign_entity_id = 'folder:' || COALESCE(f.metadata->'local'->>'folderId', f.metadata->>'folderId')))
         ORDER BY f.foreign_entity_id"#,
    )
    .bind(SOURCE)
    .bind(user_key(&authorization))
    .bind(format!("{}:%", q.kind))
    .bind(&not_sent)
    .bind(q.folder_id.filter(|_| files))
    .bind(files && q.loose)
    .fetch_all(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(Json(ItemsResponse {
        scoped,
        items: rows
            .into_iter()
            .map(|(id, metadata)| ItemResponse {
                quewd_id: id.split_once(':').map(|(_, i)| i.to_owned()).unwrap_or(id),
                kind: q.kind.clone(),
                metadata: crate::ids::effective(&metadata),
            })
            .collect(),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileUrlQuery {
    pub file_id: String,
}

#[derive(Serialize)]
pub struct FileUrlResponse {
    /// Short-lived signed URL; fetched on open, never stored.
    pub url: String,
}

/// A fresh signed URL for one linked file, signed by V2 from the R2 key on
/// the person's own link row. Only the row's owner gets a URL. Without the R2
/// settings, quewd.com signs it through the person's connection (the old path).
#[tracing::instrument(skip_all)]
async fn file_url_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Query(q): Query<FileUrlQuery>,
) -> Result<Json<FileUrlResponse>, Error> {
    let owner = user_key(&authorization);
    let metadata = sqlx::query_scalar!(
        "SELECT metadata FROM foreign_entity WHERE foreign_entity_source = $1 AND stored_for_id = $2 AND foreign_entity_id = $3",
        SOURCE,
        &owner,
        crate::ids::foreign_id("file", &q.file_id),
    )
    .fetch_optional(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    let Some(metadata) = metadata else {
        return Err(Error::BadKind);
    };
    if let Some(media) = direct(&state, &metadata) {
        return match media.sign_row(&metadata).await {
            Some(url) => Ok(Json(FileUrlResponse { url })),
            None => Err(Error::NotStored),
        };
    }
    // Fallback while R2 is not configured (or the row has no key yet):
    // quewd.com signs it, as the person, through their Quewd connection.
    let user = authorization.authorization.user.macro_user_id.clone();
    let reader = QuewdReader::new(McpQuewdSource::new(state.connections.clone(), user));
    match reader.signed_url(&q.file_id).await {
        Ok(url) => Ok(Json(FileUrlResponse { url })),
        Err(SourceError::NotConnected) => Err(Error::NotConnected),
        Err(SourceError::RateLimited) => Err(Error::Busy),
        Err(_) => Err(Error::Failed),
    }
}

/// The R2 signer, when it is configured and the row says where its bytes are.
fn direct<'a, S, Auth>(
    state: &'a QuewdRouterState<S, Auth>,
    metadata: &Value,
) -> Option<&'a crate::media::MediaSigner> {
    metadata["key"].as_str()?;
    state.media.as_ref()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderFileUrlQuery {
    pub order_id: uuid::Uuid,
    pub file_id: String,
}

/// A fresh signed URL for a file delivered in a marketplace order, for either
/// party of that order. An imported file is linked by the seller (the
/// importer), so it is signed by V2 from the R2 key on that link row, or,
/// without the R2 settings, through the seller's own Quewd connection. Anyone
/// else, or a file that order never delivered, is a 404.
#[tracing::instrument(skip_all, fields(order_id = %q.order_id))]
async fn order_file_url_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: QuewdAuthorizationExtractor<Auth, UserOrInternal>,
    Query(q): Query<OrderFileUrlQuery>,
) -> Response {
    let caller = user_key(&authorization);
    let delivered = match sqlx::query_scalar!(
        r#"SELECT 1::bigint AS "found!" FROM marketplace_order o
         JOIN marketplace_order_delivery d ON d.order_id = o.id
         WHERE o.id = $1 AND (o.buyer_user_id = $2 OR o.seller_user_id = $2)
           AND d.files @> jsonb_build_array(jsonb_build_object('kind', 'quewd_file', 'refId', $3::text))
         LIMIT 1"#,
        q.order_id,
        &caller,
        &q.file_id,
    )
    .fetch_optional(&state.db)
    .await
    {
        Ok(found) => found,
        Err(error) => {
            tracing::error!(error = ?error, "order file lookup failed");
            return Error::Failed.into_response();
        }
    };
    if delivered.is_none() {
        return StatusCode::NOT_FOUND.into_response();
    }
    let row = match sqlx::query!(
        "SELECT stored_for_id, metadata FROM foreign_entity WHERE foreign_entity_source = $1 AND foreign_entity_id = $2 ORDER BY id LIMIT 1",
        SOURCE,
        crate::ids::foreign_id("file", &q.file_id),
    )
    .fetch_optional(&state.db)
    .await
    {
        Ok(row) => row,
        Err(error) => {
            tracing::error!(error = ?error, "order file link lookup failed");
            return Error::Failed.into_response();
        }
    };
    let Some(row) = row else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if let Some(media) = direct(&state, &row.metadata) {
        return match media.sign_row(&row.metadata).await {
            Some(url) => Json(FileUrlResponse { url }).into_response(),
            None => Error::NotStored.into_response(),
        };
    }
    // Fallback while R2 is not configured: signed through the importer's
    // (the seller's) own Quewd connection.
    let Ok(user) = QuewdUserIdStr::parse_from_str(&row.stored_for_id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let reader = QuewdReader::new(McpQuewdSource::new(
        state.connections.clone(),
        user.into_owned(),
    ));
    match reader.signed_url(&q.file_id).await {
        Ok(url) => Json(FileUrlResponse { url }).into_response(),
        Err(SourceError::NotConnected) => Error::NotConnected.into_response(),
        Err(SourceError::RateLimited) => Error::Busy.into_response(),
        Err(_) => Error::Failed.into_response(),
    }
}

/// A signed link for one of `owner`'s files through their own Quewd
/// connection (when R2 signing is not set up). `None` when not connected.
pub(crate) async fn sign_through_connection<S: McpConnectionsService, Auth>(
    state: &QuewdRouterState<S, Auth>,
    owner: &str,
    file_id: &str,
) -> Result<Option<String>, Error> {
    let Ok(user) = QuewdUserIdStr::parse_from_str(owner) else {
        return Ok(None);
    };
    let reader = QuewdReader::new(McpQuewdSource::new(
        state.connections.clone(),
        user.into_owned(),
    ));
    match reader.signed_url(file_id).await {
        Ok(url) => Ok(Some(url)),
        Err(SourceError::NotConnected) => Ok(None),
        Err(SourceError::RateLimited) => Err(Error::Busy),
        Err(_) => Err(Error::Failed),
    }
}

/// Most files one share answers with; a bigger folder shows its first ones.
pub(crate) const SHARE_FILE_LIMIT: usize = 50;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedFile {
    pub name: String,
    pub mime: Option<String>,
    /// Short-lived signed URL; fetched on open, never stored.
    pub url: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareResponse {
    pub title: String,
    pub scope: String,
    pub files: Vec<SharedFile>,
    /// Set on a link the owner sent for one video: guests may comment and approve.
    pub guest: Option<GuestInfo>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GuestInfo {
    pub approved: bool,
    pub approved_by: Option<String>,
    /// What the client said when approving, if anything.
    pub approval_note: Option<String>,
    /// The newest request for revisions, while not approved.
    pub revisions: Option<crate::review::RevisionRequest>,
    pub revision_rounds: i64,
}

/// An old quewd.com review link (`/share/<token>`), opened by anyone holding
/// it: no sign-in, as on quewd.com. The token is looked up by its SHA-256
/// (`quewd_share_link`); each file is signed by V2 from the R2 key on the
/// importer's link row, or, without the R2 settings, through the importer's
/// own Quewd connection. Unknown, expired or not-imported links
/// are a 404: the page says the link has moved.
#[tracing::instrument(skip_all, fields(files = tracing::field::Empty))]
async fn share_handler<S: McpConnectionsService, Auth: QuewdAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    Path(token): Path<String>,
) -> Response {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(token.as_bytes()).to_vec();
    let link: Option<(String, String, Vec<String>, Option<String>)> = match sqlx::query_as(
        "SELECT scope, title, file_ids, owner_id FROM quewd_share_link WHERE token_sha256 = $1 AND (expires_at IS NULL OR expires_at > now())",
    )
    .bind(&digest)
    .fetch_optional(&state.db)
    .await
    {
        Ok(link) => link,
        Err(error) => {
            tracing::error!(error = ?error, "share lookup failed");
            return Error::Failed.into_response();
        }
    };
    let Some((link_scope, link_title, link_files, link_owner)) = link else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if let Some(file_id) = link_files.first() {
        match crate::portal::review_still_open(&state.db, &digest, file_id).await {
            Ok(true) => {}
            Ok(false) => return StatusCode::NOT_FOUND.into_response(),
            Err(error) => return error.into_response(),
        }
    }
    let mut files = Vec::new();
    let mut failed = false;
    for file_id in link_files.iter().take(SHARE_FILE_LIMIT) {
        // A link the app made only opens its owner's files, and never one the
        // owner moved to Trash. Links carried over from quewd.com have no owner.
        let row: Result<Option<(String, Value)>, _> = sqlx::query_as(
            "SELECT stored_for_id, metadata FROM foreign_entity WHERE foreign_entity_source = $1 AND foreign_entity_id = $2 \
             AND ($3::text IS NULL OR stored_for_id = $3) \
             AND COALESCE(metadata->'local'->>'hidden', '') <> 'true' ORDER BY id LIMIT 1",
        )
        .bind(SOURCE)
        .bind(crate::ids::foreign_id("file", file_id))
        .bind(link_owner.as_deref())
        .fetch_optional(&state.db)
        .await;
        let row = match row {
            Ok(row) => row,
            Err(error) => {
                tracing::error!(error = ?error, "share file lookup failed");
                failed = true;
                continue;
            }
        };
        let Some((stored_for_id, metadata)) = row else {
            continue;
        };
        let url = if let Some(media) = direct(&state, &metadata) {
            media.sign_preview(&metadata).await
        } else {
            // Fallback while R2 is not configured: signed through the
            // importer's own Quewd connection.
            let Ok(user) = QuewdUserIdStr::parse_from_str(&stored_for_id) else {
                continue;
            };
            let reader = QuewdReader::new(McpQuewdSource::new(
                state.connections.clone(),
                user.into_owned(),
            ));
            match reader.signed_url(file_id).await {
                Ok(url) => Some(url),
                Err(SourceError::NotConnected) => None,
                Err(_) => {
                    failed = true;
                    None
                }
            }
        };
        if let Some(url) = url {
            files.push(SharedFile {
                name: metadata["name"].as_str().unwrap_or_default().to_owned(),
                mime: metadata["mime"].as_str().map(str::to_owned),
                url,
            });
        }
    }
    tracing::Span::current().record("files", files.len());
    if files.is_empty() {
        return if failed {
            Error::Failed.into_response()
        } else {
            StatusCode::NOT_FOUND.into_response()
        };
    }
    (
        [("cache-control", "no-store")],
        Json(ShareResponse {
            title: link_title,
            scope: link_scope,
            files,
            guest: crate::review::guest_link(&state, &token)
                .await
                .ok()
                .map(|g| GuestInfo {
                    approved: g.approved,
                    approved_by: g.approved_by,
                    approval_note: g.approval_note,
                    revisions: g.revisions,
                    revision_rounds: g.revision_rounds,
                }),
        }),
    )
        .into_response()
}
