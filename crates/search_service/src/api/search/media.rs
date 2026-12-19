//! Search over what images and videos show, as part of the one search.
//!
//! Off unless `MEDIA_SEARCH_INDEX`, `MEDIA_MODEL_ID`, `MEDIA_EMBEDDING_DIM` and
//! `MEDIA_QUERY_ENCODER_URL` are all set. Off, [`media_items`] finds nothing and
//! the search routes behave exactly as before.
use std::{collections::HashMap, sync::Arc, sync::LazyLock};

use axum::{Router, extract::State, response::Json, routing::post};
use model::response::ErrorResponse;
use models_search::document::DocumentSearchResponseItemWithMetadata;
use opensearch_client::media::MediaKind;
use quewd_authorization::{QuewdAuthorizationExtractor, UserOrInternal};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::{
    api::{
        context::{SearchAuthorizationService, SearchHandlerState},
        search::simple::SearchError,
    },
    domain::media_search::{
        MediaSearchConfig, MediaSearchError, MediaSearchService,
        guard::InSearchGuard,
        present::{QuewdFileMediaItem, media_document_items, quewd_file_items},
    },
    domain::search_lanes::SearchCaller,
    outbound::media_search::{
        DbMediaAccess, HttpQueryEncoder, OpensearchMediaIndex, quewd_files_of_owner,
    },
};

/// How long media results may take inside the unified search before it goes on without them.
const IN_SEARCH_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(2);
/// Media searches that may run in this process at once, inside searches. Past it a search goes on without media.
const MAX_IN_SEARCH: usize = 8;
static IN_SEARCH_SLOTS: LazyLock<tokio::sync::Semaphore> =
    LazyLock::new(|| tokio::sync::Semaphore::new(MAX_IN_SEARCH));
/// After a failure, searches skip media for this long, so a dead encoder
/// costs one search the time-out and the rest nothing.
const COOLDOWN: std::time::Duration = std::time::Duration::from_secs(30);
static GUARD: LazyLock<InSearchGuard> =
    LazyLock::new(|| InSearchGuard::new(IN_SEARCH_TIMEOUT, COOLDOWN));

/// Documents a media search returns when the caller names no limit.
const DEFAULT_LIMIT: usize = 10;
/// Most documents one media search returns.
const MAX_LIMIT: usize = 50;

struct MediaRuntime {
    config: MediaSearchConfig,
    encoder: Arc<HttpQueryEncoder>,
}

/// Built once from the environment. `None` means media search is off.
static RUNTIME: LazyLock<Option<MediaRuntime>> = LazyLock::new(|| {
    let config = MediaSearchConfig::from_env()?;
    let encoder = HttpQueryEncoder::from_env(&config.model_id)?;
    tracing::info!(
        index = %config.index,
        model_id = %config.model_id,
        dim = config.dim,
        "media search is on"
    );
    Some(MediaRuntime {
        config,
        encoder: Arc::new(encoder),
    })
});

/// Whether media search is set up in this process.
pub fn enabled() -> bool {
    RUNTIME.is_some()
}

/// Request to search what images and videos show.
#[derive(Debug, Deserialize, ToSchema)]
pub struct MediaSearchRequest {
    /// What to look for, in words: "red car on a beach".
    pub query: String,
    /// Documents to return. Defaults to 10, at most 50.
    #[serde(default)]
    pub limit: Option<usize>,
}

/// Documents whose images or video moments match.
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct MediaSearchResponse {
    /// Matching documents, best first. Each result carries `media_start_ms`
    /// and `media_end_ms`: where in the video the match is.
    pub results: Vec<DocumentSearchResponseItemWithMetadata>,
    /// Matching files imported from quewd.com, best first. They are not V2
    /// documents: open one with `/quewd/file-url?fileId=` and seek to a
    /// segment's `startMs`.
    pub quewd_files: Vec<QuewdFileMediaItem>,
}

/// What a media search found.
pub(in crate::api::search) struct MediaFound {
    pub documents: Vec<DocumentSearchResponseItemWithMetadata>,
    pub quewd_files: Vec<QuewdFileMediaItem>,
}

/// The documents whose media match `query`, for `user_id`. Empty when media
/// search is off, the query is not worth encoding or anything fails: it only
/// adds to a search, so it never fails one.
pub(in crate::api::search) async fn media_items(
    ctx: &SearchHandlerState,
    caller: SearchCaller,
    user_id: &str,
    query: &str,
    limit: usize,
) -> Vec<DocumentSearchResponseItemWithMetadata> {
    if GUARD.cooling_down() {
        return vec![];
    }
    let Ok(_slot) = IN_SEARCH_SLOTS.try_acquire() else {
        tracing::warn!("media searches are all busy; searching without them");
        return vec![];
    };
    let search = async {
        // The caller's own lane limits media searches like any other of
        // theirs; a full lane means no media, never a longer wait.
        let _turn = ctx
            .search_lanes
            .take_turn(caller)
            .await
            .map_err(|_| MediaSearchError::Backend("the caller's lane is full".into()))?;
        match try_media_items(ctx, user_id, query, limit).await {
            // A query not worth encoding is no failure.
            Err(MediaSearchError::QueryTooShort) => Ok(MediaFound {
                documents: vec![],
                quewd_files: vec![],
            }),
            other => other,
        }
    };
    match GUARD.run(search).await {
        Some(found) => found.documents,
        None => vec![],
    }
}

async fn try_media_items(
    ctx: &SearchHandlerState,
    user_id: &str,
    query: &str,
    limit: usize,
) -> Result<MediaFound, MediaSearchError> {
    let empty = || MediaFound {
        documents: vec![],
        quewd_files: vec![],
    };
    let Some(runtime) = RUNTIME.as_ref() else {
        return Ok(empty());
    };
    let service = MediaSearchService {
        config: runtime.config.clone(),
        encoder: runtime.encoder.clone(),
        index: OpensearchMediaIndex(ctx.opensearch_client.clone()),
        access: DbMediaAccess(ctx.db.clone()),
    };
    let matches = service.search(user_id, query, limit).await?;
    if matches.is_empty() {
        return Ok(empty());
    }
    let backend = |e: &dyn std::fmt::Display| MediaSearchError::Backend(e.to_string());
    let ids_of = |kind| -> Vec<String> {
        matches
            .iter()
            .filter(|m| m.kind == kind)
            .map(|m| m.document_id.clone())
            .collect()
    };
    let document_ids = ids_of(MediaKind::Document);
    let documents: HashMap<_, _> = if document_ids.is_empty() {
        HashMap::new()
    } else {
        quewd_db_client::document::get_document_history::get_document_history_info(
            &ctx.db,
            user_id,
            &document_ids,
        )
        .await
        .map_err(|e| backend(&e))?
    };
    let files = quewd_files_of_owner(&ctx.db, user_id, &ids_of(MediaKind::QuewdFile))
        .await
        .map_err(|e| backend(&e))?;
    let quewd_files = quewd_file_items(&matches, &files);
    Ok(MediaFound {
        documents: media_document_items(matches, &documents),
        quewd_files,
    })
}

/// Search what images and videos show
#[utoipa::path(
    post,
    path = "/search/media",
    operation_id = "media_search",
    request_body = MediaSearchRequest,
    responses(
        (status = 200, body = MediaSearchResponse),
        (status = 400, body = ErrorResponse),
        (status = 401, body = ErrorResponse),
        (status = 404, body = ErrorResponse, description = "Media search is not set up."),
        (status = 500, body = ErrorResponse),
    )
)]
pub async fn handler(
    State(ctx): State<SearchHandlerState>,
    authorization: QuewdAuthorizationExtractor<SearchAuthorizationService, UserOrInternal>,
    Json(req): Json<MediaSearchRequest>,
) -> Result<Json<MediaSearchResponse>, MediaRouteError> {
    if !enabled() {
        return Err(MediaRouteError::Off);
    }
    let user_id = &authorization.authorization.user.user_context.user_id;
    let limit = req.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    match try_media_items(&ctx, user_id, &req.query, limit).await {
        Ok(found) => Ok(Json(MediaSearchResponse {
            results: found.documents,
            quewd_files: found.quewd_files,
        })),
        Err(MediaSearchError::QueryTooShort) => {
            Err(MediaRouteError::Search(SearchError::EmptyQuery))
        }
        Err(error) => {
            tracing::error!(%error, "media search failed");
            Err(MediaRouteError::Unavailable)
        }
    }
}

/// Why the media route answered with an error.
#[derive(Debug, thiserror::Error)]
pub enum MediaRouteError {
    /// Not set up in this environment.
    #[error("media search is not set up")]
    Off,
    /// The encoder or the index is not answering.
    #[error("media search is unavailable; try again shortly")]
    Unavailable,
    /// The request itself was refused.
    #[error(transparent)]
    Search(SearchError),
}

impl axum::response::IntoResponse for MediaRouteError {
    fn into_response(self) -> axum::response::Response {
        use axum::http::StatusCode;
        match self {
            Self::Search(error) => error.into_response(),
            Self::Off => (
                StatusCode::NOT_FOUND,
                Json(ErrorResponse {
                    message: self.to_string().into(),
                }),
            )
                .into_response(),
            Self::Unavailable => (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(ErrorResponse {
                    message: self.to_string().into(),
                }),
            )
                .into_response(),
        }
    }
}

/// The media search route.
pub fn router() -> Router<SearchHandlerState> {
    Router::new().route("/", post(handler))
}
