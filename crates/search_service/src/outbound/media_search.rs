//! Adapters for media search: the query encoder over HTTP, the OpenSearch
//! media index and the database's word on who may see a document.
use std::{collections::HashSet, sync::Arc, time::Duration};

use async_trait::async_trait;
use model::item::{ShareableItem, ShareableItemType};
use opensearch_client::{
    OpensearchClient,
    media::{MediaKind, MediaKnnQuery, MediaSegmentHit},
};
use readonly_pool::ReadOnlyPool;

use crate::domain::media_search::{
    EncodedQuery, MediaAccessSource, MediaIndex, MediaSearchError, QueryEncoder,
};

/// How long the encoder gets to answer. A search is waiting on it.
const ENCODER_TIMEOUT: Duration = Duration::from_secs(5);

/// Encodes query text through a small CPU service:
/// `POST {url}/encode {"model_id", "texts": [..]}` answers
/// `{"model_id", "dim", "embeddings": [[..]]}`.
pub struct HttpQueryEncoder {
    client: reqwest::Client,
    url: String,
    model_id: String,
    token: Option<String>,
}

#[derive(serde::Serialize)]
struct EncodeRequest<'a> {
    model_id: &'a str,
    texts: [&'a str; 1],
}

#[derive(serde::Deserialize)]
struct EncodeResponse {
    model_id: String,
    embeddings: Vec<Vec<f32>>,
}

impl HttpQueryEncoder {
    /// An encoder at `url` (no trailing path) for `model_id`.
    pub fn new(url: &str, model_id: &str, token: Option<String>) -> Option<Self> {
        let client = reqwest::Client::builder()
            .timeout(ENCODER_TIMEOUT)
            .build()
            .ok()?;
        Some(Self {
            client,
            url: url.trim().trim_end_matches('/').to_owned(),
            model_id: model_id.to_owned(),
            token: token.filter(|t| !t.trim().is_empty()),
        })
    }

    /// Reads `MEDIA_QUERY_ENCODER_URL` and, optionally,
    /// `MEDIA_QUERY_ENCODER_TOKEN`. `None` when the URL is not set.
    pub fn from_env(model_id: &str) -> Option<Self> {
        let url = quewd_env_var::optional_read_env_var("MEDIA_QUERY_ENCODER_URL")
            .ok()
            .flatten()?;
        if url.trim().is_empty() {
            return None;
        }
        Self::new(
            &url,
            model_id,
            quewd_env_var::optional_read_env_var("MEDIA_QUERY_ENCODER_TOKEN")
                .ok()
                .flatten(),
        )
    }
}

#[async_trait]
impl QueryEncoder for HttpQueryEncoder {
    async fn encode(&self, text: &str) -> Result<EncodedQuery, MediaSearchError> {
        let mut request = self
            .client
            .post(format!("{}/encode", self.url))
            .json(&EncodeRequest {
                model_id: &self.model_id,
                texts: [text],
            });
        if let Some(token) = &self.token {
            request = request.bearer_auth(token);
        }
        let response = request
            .send()
            .await
            .map_err(|e| MediaSearchError::Encoder(e.without_url().to_string()))?;
        if !response.status().is_success() {
            return Err(MediaSearchError::Encoder(format!(
                "encoder answered {}",
                response.status()
            )));
        }
        let body: EncodeResponse = response
            .json()
            .await
            .map_err(|e| MediaSearchError::Encoder(e.without_url().to_string()))?;
        let vector = body
            .embeddings
            .into_iter()
            .next()
            .ok_or_else(|| MediaSearchError::Encoder("no embedding in answer".into()))?;
        Ok(EncodedQuery {
            model_id: body.model_id,
            vector,
        })
    }
}

/// The media index in OpenSearch.
pub struct OpensearchMediaIndex(pub Arc<OpensearchClient>);

#[async_trait]
impl MediaIndex for OpensearchMediaIndex {
    async fn nearest(
        &self,
        query: MediaKnnQuery,
    ) -> Result<Vec<MediaSegmentHit>, MediaSearchError> {
        self.0
            .search_media_segments(&query)
            .await
            .map_err(|e| MediaSearchError::Backend(e.to_string()))
    }
}

/// Who may see a document, from the database.
pub struct DbMediaAccess(pub ReadOnlyPool);

#[async_trait]
impl MediaAccessSource for DbMediaAccess {
    async fn shared_document_ids(&self, user_id: &str) -> Result<Vec<String>, MediaSearchError> {
        quewd_db_client::item_access::get_accessible_items::get_user_accessible_items(
            &self.0,
            user_id,
            Some("document".to_string()),
            true,
        )
        .await
        .map(|items| items.into_iter().map(|i| i.item_id).collect())
        .map_err(|e| MediaSearchError::Backend(e.to_string()))
    }

    async fn visible_now(
        &self,
        user_id: &str,
        files: &[(MediaKind, String)],
    ) -> Result<HashSet<(MediaKind, String)>, MediaSearchError> {
        let backend = |e: &dyn std::fmt::Display| MediaSearchError::Backend(e.to_string());
        let documents: Vec<ShareableItem> = files
            .iter()
            .filter(|(kind, _)| *kind == MediaKind::Document)
            .map(|(_, id)| ShareableItem {
                item_id: id.clone(),
                item_type: ShareableItemType::Document,
            })
            .collect();
        let quewd: Vec<String> = files
            .iter()
            .filter(|(kind, _)| *kind == MediaKind::QuewdFile)
            .map(|(_, id)| id.clone())
            .collect();
        let mut visible = HashSet::new();
        if !documents.is_empty() {
            let allowed = quewd_db_client::item_access::validate_user_accessible_items(
                &self.0, user_id, documents,
            )
            .await
            .map_err(|e| backend(&e))?;
            visible.extend(
                allowed
                    .into_iter()
                    .map(|i| (MediaKind::Document, i.item_id)),
            );
        }
        if !quewd.is_empty() {
            let found = quewd_files_of_owner(&self.0, user_id, &quewd)
                .await
                .map_err(|e| backend(&e))?;
            visible.extend(found.into_keys().map(|id| (MediaKind::QuewdFile, id)));
        }
        Ok(visible)
    }
}

/// `foreign_entity.foreign_entity_source` of imported quewd.com items.
const QUEWD_SOURCE: &str = "quewd";
/// Imported files are stored under `file:<legacy file id>` (import_quewd ids).
const QUEWD_FILE_PREFIX: &str = "file:";

/// What an imported quewd.com file is called and what it is.
#[derive(Debug, Clone, PartialEq)]
pub struct QuewdFileInfo {
    /// File name.
    pub name: String,
    /// MIME type, when known.
    pub mime: Option<String>,
    /// Size in bytes, 0 when unknown.
    pub size: u64,
}

/// Of `file_ids` (legacy quewd.com file ids), the imported files filed under
/// `owner`: the link row is the whole access rule for them.
pub async fn quewd_files_of_owner(
    pool: &sqlx::PgPool,
    owner: &str,
    file_ids: &[String],
) -> Result<std::collections::HashMap<String, QuewdFileInfo>, sqlx::Error> {
    quewd_file_rows(pool, Some(owner), file_ids)
        .await
        .map(|rows| rows.into_iter().map(|(id, _, info)| (id, info)).collect())
}

/// Of `file_ids`, the imported files with their owner, whoever it is. For the
/// importer, which records the owner on each segment.
pub async fn quewd_file_owners(
    pool: &sqlx::PgPool,
    file_ids: &[String],
) -> Result<std::collections::HashMap<String, String>, sqlx::Error> {
    quewd_file_rows(pool, None, file_ids)
        .await
        .map(|rows| rows.into_iter().map(|(id, owner, _)| (id, owner)).collect())
}

async fn quewd_file_rows(
    pool: &sqlx::PgPool,
    owner: Option<&str>,
    file_ids: &[String],
) -> Result<Vec<(String, String, QuewdFileInfo)>, sqlx::Error> {
    use sqlx::Row;
    if file_ids.is_empty() {
        return Ok(vec![]);
    }
    let keys: Vec<String> = file_ids
        .iter()
        .map(|id| format!("{QUEWD_FILE_PREFIX}{id}"))
        .collect();
    // Runtime query on purpose: `query!` needs a prepared offline cache entry,
    // which needs the production schema. Columns are read by name below.
    #[allow(clippy::disallowed_methods)]
    let rows = sqlx::query(
        "SELECT foreign_entity_id, stored_for_id, metadata FROM foreign_entity \
         WHERE foreign_entity_source = $1 AND foreign_entity_id = ANY($2) \
         AND stored_for_auth_entity = 'user' AND ($3::text IS NULL OR stored_for_id = $3)",
    )
    .bind(QUEWD_SOURCE)
    .bind(&keys)
    .bind(owner)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .filter_map(|row| {
            let key: String = row.get("foreign_entity_id");
            let id = key.strip_prefix(QUEWD_FILE_PREFIX)?.to_owned();
            let stored_for: String = row.get("stored_for_id");
            let metadata: serde_json::Value = row.get("metadata");
            let info = QuewdFileInfo {
                name: metadata["name"].as_str().unwrap_or_default().to_owned(),
                mime: metadata["mime"].as_str().map(str::to_owned),
                size: metadata["size"].as_u64().unwrap_or(0),
            };
            Some((id, stored_for, info))
        })
        .collect())
}
