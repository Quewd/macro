//! `/quewd/sync` and `/quewd/items`: the app's own routes over the link rows.
//! The signed-in person's own Quewd connection is the only way in; rows are
//! filed under their user id. Nothing here writes to quewd.com.

use crate::ids::SOURCE;
use crate::mcp::McpQuewdSource;
use crate::pg::PgLinkStore;
use crate::reader::QuewdReader;
use crate::source::SourceError;
use crate::sync::{sync_once, SyncError};
use axum::{
    extract::{FromRef, Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use connectors::McpConnectionsService;
use quewd_authorization::{
    MacroAuthorizationExtractor, MacroAuthorizationService, MacroAuthorizationState, UserOrInternal,
};
use serde::{Deserialize, Serialize};
use quewd_user_id::cowlike::CowLike as _;
use quewd_user_id::user_id::MacroUserIdStr;
use serde_json::Value;
use sqlx::{PgPool, Row};
use std::sync::Arc;

/// What the routes run on.
pub struct QuewdRouterState<S, Auth> {
    pub connections: Arc<S>,
    pub db: PgPool,
    pub authorization_state: MacroAuthorizationState<Auth>,
}

impl<S, Auth> Clone for QuewdRouterState<S, Auth> {
    fn clone(&self) -> Self {
        Self {
            connections: self.connections.clone(),
            db: self.db.clone(),
            authorization_state: self.authorization_state.clone(),
        }
    }
}

impl<S, Auth> FromRef<QuewdRouterState<S, Auth>> for MacroAuthorizationState<Auth> {
    fn from_ref(state: &QuewdRouterState<S, Auth>) -> Self {
        state.authorization_state.clone()
    }
}

/// The routes, mounted by the service next to `/connectors`.
pub fn quewd_router<S, Auth, Global>(state: QuewdRouterState<S, Auth>) -> Router<Global>
where
    S: McpConnectionsService,
    Auth: MacroAuthorizationService,
    Global: Send + Sync,
{
    Router::new()
        .route("/quewd/sync", post(sync_handler::<S, Auth>))
        .route("/quewd/items", get(items_handler::<S, Auth>))
        .route("/quewd/file-url", get(file_url_handler::<S, Auth>))
        .route("/quewd/order-file-url", get(order_file_url_handler::<S, Auth>))
        .route("/quewd/share/{token}", get(share_handler::<S, Auth>))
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
pub struct ItemsQuery {
    /// brand | project | folder | file | task
    pub kind: String,
}

#[derive(Serialize)]
pub struct ItemsResponse {
    pub items: Vec<ItemResponse>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemResponse {
    pub quewd_id: String,
    pub kind: String,
    pub metadata: Value,
}

enum Error {
    NotConnected,
    Busy,
    Failed,
    BadKind,
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let (code, text) = match self {
            Error::NotConnected => (StatusCode::CONFLICT, "quewd is not connected"),
            Error::Busy => (StatusCode::TOO_MANY_REQUESTS, "quewd is rate limiting; try again shortly"),
            Error::Failed => (StatusCode::BAD_GATEWAY, "quewd could not be read; nothing was changed"),
            Error::BadKind => (StatusCode::BAD_REQUEST, "unknown kind"),
        };
        (code, text).into_response()
    }
}

fn user_key<Auth: MacroAuthorizationService>(a: &MacroAuthorizationExtractor<Auth, UserOrInternal>) -> String {
    a.authorization.user.macro_user_id.as_ref().to_owned()
}

#[tracing::instrument(skip_all)]
async fn sync_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
) -> Result<Json<SyncResponse>, Error> {
    let user = authorization.authorization.user.macro_user_id.clone();
    let owner = user_key(&authorization);
    let reader = QuewdReader::new(McpQuewdSource::new(state.connections.clone(), user));
    let store = PgLinkStore::new(state.db.clone());
    match sync_once(&reader, &store, &owner).await {
        Ok(r) => Ok(Json(SyncResponse { created: r.created, updated: r.updated, unchanged: r.unchanged, removed: r.removed })),
        Err(SyncError::Source(SourceError::NotConnected)) => Err(Error::NotConnected),
        Err(SyncError::Source(SourceError::RateLimited)) => Err(Error::Busy),
        Err(error) => {
            tracing::warn!(error = %error, "quewd sync stopped; no rows changed");
            Err(Error::Failed)
        }
    }
}

#[tracing::instrument(skip_all)]
async fn items_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
    Query(q): Query<ItemsQuery>,
) -> Result<Json<ItemsResponse>, Error> {
    if !matches!(q.kind.as_str(), "brand" | "project" | "folder" | "file" | "task") {
        return Err(Error::BadKind);
    }
    let rows = sqlx::query(
        "SELECT foreign_entity_id, metadata FROM foreign_entity \
         WHERE foreign_entity_source = $1 AND stored_for_id = $2 AND stored_for_auth_entity = 'user' \
         AND foreign_entity_id LIKE $3 ORDER BY foreign_entity_id",
    )
    .bind(SOURCE)
    .bind(user_key(&authorization))
    .bind(format!("{}:%", q.kind))
    .fetch_all(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(Json(ItemsResponse {
        items: rows
            .into_iter()
            .map(|r| {
                let id: String = r.get("foreign_entity_id");
                ItemResponse {
                    quewd_id: id.split_once(':').map(|(_, i)| i.to_owned()).unwrap_or(id),
                    kind: q.kind.clone(),
                    metadata: r.get("metadata"),
                }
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

/// A fresh signed URL for one linked file. Only files this person's link rows
/// hold are signed; quewd.com still checks the person's own access.
#[tracing::instrument(skip_all)]
async fn file_url_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
    Query(q): Query<FileUrlQuery>,
) -> Result<Json<FileUrlResponse>, Error> {
    let owner = user_key(&authorization);
    let linked: Option<i64> = sqlx::query_scalar(
        "SELECT 1::bigint FROM foreign_entity WHERE foreign_entity_source = $1 AND stored_for_id = $2 AND foreign_entity_id = $3",
    )
    .bind(SOURCE)
    .bind(&owner)
    .bind(crate::ids::foreign_id("file", &q.file_id))
    .fetch_optional(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    if linked.is_none() {
        return Err(Error::BadKind);
    }
    let user = authorization.authorization.user.macro_user_id.clone();
    let reader = QuewdReader::new(McpQuewdSource::new(state.connections.clone(), user));
    match reader.signed_url(&q.file_id).await {
        Ok(url) => Ok(Json(FileUrlResponse { url })),
        Err(SourceError::NotConnected) => Err(Error::NotConnected),
        Err(SourceError::RateLimited) => Err(Error::Busy),
        Err(_) => Err(Error::Failed),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderFileUrlQuery {
    pub order_id: uuid::Uuid,
    pub file_id: String,
}

/// A fresh signed URL for a file delivered in a marketplace order, for either
/// party of that order: an imported file is linked by the seller, so it is
/// signed through the seller's (the importer's) connection. Anyone else, or a
/// file that order never delivered, is a 404.
#[tracing::instrument(skip_all, fields(order_id = %q.order_id))]
async fn order_file_url_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
    Query(q): Query<OrderFileUrlQuery>,
) -> Response {
    let caller = user_key(&authorization);
    let delivered: Option<i64> = match sqlx::query_scalar(
        "SELECT 1::bigint FROM marketplace_order o
         JOIN marketplace_order_delivery d ON d.order_id = o.id
         WHERE o.id = $1 AND (o.buyer_user_id = $2 OR o.seller_user_id = $2)
           AND d.files @> jsonb_build_array(jsonb_build_object('kind', 'quewd_file', 'refId', $3::text))
         LIMIT 1",
    )
    .bind(q.order_id)
    .bind(&caller)
    .bind(&q.file_id)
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
    let owner: Option<String> = match sqlx::query_scalar(
        "SELECT stored_for_id FROM foreign_entity WHERE foreign_entity_source = $1 AND foreign_entity_id = $2 ORDER BY id LIMIT 1",
    )
    .bind(SOURCE)
    .bind(crate::ids::foreign_id("file", &q.file_id))
    .fetch_optional(&state.db)
    .await
    {
        Ok(owner) => owner,
        Err(error) => {
            tracing::error!(error = ?error, "order file link lookup failed");
            return Error::Failed.into_response();
        }
    };
    let Some(user) = owner.and_then(|owner| MacroUserIdStr::parse_from_str(&owner).ok().map(|user| user.into_owned())) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let reader = QuewdReader::new(McpQuewdSource::new(state.connections.clone(), user));
    match reader.signed_url(&q.file_id).await {
        Ok(url) => Json(FileUrlResponse { url }).into_response(),
        Err(SourceError::NotConnected) => Error::NotConnected.into_response(),
        Err(SourceError::RateLimited) => Error::Busy.into_response(),
        Err(_) => Error::Failed.into_response(),
    }
}

/// Most files one share answers with; a bigger folder shows its first ones.
const SHARE_FILE_LIMIT: usize = 50;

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
}

/// An old quewd.com review link (`/share/<token>`), opened by anyone holding
/// it: no sign-in, as on quewd.com. The token is looked up by its SHA-256
/// (`quewd_share_link`); each file plays through the person who imported it,
/// with their own Quewd connection. Unknown, expired or not-imported links
/// are a 404: the page says the link has moved.
#[tracing::instrument(skip_all, fields(files = tracing::field::Empty))]
async fn share_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    Path(token): Path<String>,
) -> Response {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(token.as_bytes()).to_vec();
    let link: Option<(String, String, Vec<String>)> = match sqlx::query_as(
        "SELECT scope, title, file_ids FROM quewd_share_link WHERE token_sha256 = $1 AND (expires_at IS NULL OR expires_at > now())",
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
    let Some((scope, title, file_ids)) = link else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mut files = Vec::new();
    let mut failed = false;
    for file_id in file_ids.iter().take(SHARE_FILE_LIMIT) {
        let owner: Option<(String, Value)> = match sqlx::query_as(
            "SELECT stored_for_id, metadata FROM foreign_entity WHERE foreign_entity_source = $1 AND foreign_entity_id = $2 ORDER BY id LIMIT 1",
        )
        .bind(SOURCE)
        .bind(crate::ids::foreign_id("file", file_id))
        .fetch_optional(&state.db)
        .await
        {
            Ok(owner) => owner,
            Err(error) => {
                tracing::error!(error = ?error, "share file lookup failed");
                failed = true;
                continue;
            }
        };
        let Some((owner, metadata)) = owner else { continue };
        let Ok(user) = MacroUserIdStr::parse_from_str(&owner) else { continue };
        let reader = QuewdReader::new(McpQuewdSource::new(state.connections.clone(), user.into_owned()));
        match reader.signed_url(file_id).await {
            Ok(url) => files.push(SharedFile {
                name: metadata["name"].as_str().unwrap_or_default().to_owned(),
                mime: metadata["mime"].as_str().map(str::to_owned),
                url,
            }),
            Err(SourceError::NotConnected) => {}
            Err(_) => failed = true,
        }
    }
    tracing::Span::current().record("files", files.len());
    if files.is_empty() {
        return if failed { Error::Failed.into_response() } else { StatusCode::NOT_FOUND.into_response() };
    }
    (
        [("cache-control", "no-store")],
        Json(ShareResponse { title, scope, files }),
    )
        .into_response()
}
