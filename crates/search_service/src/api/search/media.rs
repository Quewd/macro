//! Search over what images and videos show, as part of the one search.
//!
//! Off unless `MEDIA_SEARCH_INDEX`, `MEDIA_MODEL_ID`, `MEDIA_EMBEDDING_DIM` and
//! `MEDIA_QUERY_ENCODER_URL` are all set. Off, [`media_items`] finds nothing and
//! the search routes behave exactly as before.
use std::{collections::HashMap, sync::Arc, sync::LazyLock};

use axum::{Router, extract::State, response::Json, routing::post};
use model::response::ErrorResponse;
use models_search::document::DocumentSearchResponseItemWithMetadata;
use quewd_authorization::{MacroAuthorizationExtractor, UserOrInternal};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::{
    api::{
        context::{SearchAuthorizationService, SearchHandlerState},
        search::simple::SearchError,
    },
    domain::media_search::{
        MediaSearchConfig, MediaSearchError, MediaSearchService, present::media_document_items,
    },
    outbound::media_search::{DbMediaAccess, HttpQueryEncoder, OpensearchMediaIndex},
};

/// How long media results may take inside the unified search before it goes on without them.
const IN_SEARCH_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(2);
/// Media searches that may run in this process at once, inside searches. Past it a search goes on without media.
const MAX_IN_SEARCH: usize = 8;
static IN_SEARCH_SLOTS: LazyLock<tokio::sync::Semaphore> =
    LazyLock::new(|| tokio::sync::Semaphore::new(MAX_IN_SEARCH));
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
pub struct MediaSearchResponse {
    /// Matching documents, best first. Each result carries `media_start_ms`
    /// and `media_end_ms`: where in the video the match is.
    pub results: Vec<DocumentSearchResponseItemWithMetadata>,
}

/// The documents whose media match `query`, for `user_id`. Empty when media
/// search is off, the query is not worth encoding or anything fails: it only
/// adds to a search, so it never fails one.
pub(in crate::api::search) async fn media_items(
    ctx: &SearchHandlerState,
    user_id: &str,
    query: &str,
    limit: usize,
) -> Vec<DocumentSearchResponseItemWithMetadata> {
    let Ok(_slot) = IN_SEARCH_SLOTS.try_acquire() else {
        tracing::warn!("media searches are all busy; searching without them");
        return vec![];
    };
    let search = try_media_items(ctx, user_id, query, limit);
    let outcome = tokio::time::timeout(IN_SEARCH_TIMEOUT, search)
        .await
        .unwrap_or_else(|_| Err(MediaSearchError::Backend("timed out".into())));
    match outcome {
        Ok(items) => items,
        Err(MediaSearchError::QueryTooShort) => vec![],
        Err(error) => {
            tracing::warn!(%error, "media search failed; searching without it");
            vec![]
        }
    }
}

async fn try_media_items(
    ctx: &SearchHandlerState,
    user_id: &str,
    query: &str,
    limit: usize,
) -> Result<Vec<DocumentSearchResponseItemWithMetadata>, MediaSearchError> {
    let Some(runtime) = RUNTIME.as_ref() else {
        return Ok(vec![]);
    };
    let service = MediaSearchService {
        config: runtime.config.clone(),
        encoder: runtime.encoder.clone(),
        index: OpensearchMediaIndex(ctx.opensearch_client.clone()),
        access: DbMediaAccess(ctx.db.clone()),
    };
    let matches = service.search(user_id, query, limit).await?;
    if matches.is_empty() {
        return Ok(vec![]);
    }
    let ids: Vec<String> = matches.iter().map(|m| m.document_id.clone()).collect();
    let documents: HashMap<_, _> =
        quewd_db_client::document::get_document_history::get_document_history_info(
            &ctx.db, user_id, &ids,
        )
        .await
        .map_err(|e| MediaSearchError::Backend(e.to_string()))?;
    Ok(media_document_items(matches, &documents))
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
    authorization: MacroAuthorizationExtractor<SearchAuthorizationService, UserOrInternal>,
    Json(req): Json<MediaSearchRequest>,
) -> Result<Json<MediaSearchResponse>, MediaRouteError> {
    if !enabled() {
        return Err(MediaRouteError::Off);
    }
    let user_id = &authorization.authorization.user.user_context.user_id;
    let limit = req.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    match try_media_items(&ctx, user_id, &req.query, limit).await {
        Ok(results) => Ok(Json(MediaSearchResponse { results })),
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
