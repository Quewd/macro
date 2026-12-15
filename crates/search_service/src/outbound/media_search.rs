//! Adapters for media search: the query encoder over HTTP, the OpenSearch
//! media index and the database's word on who may see a document.
use std::{collections::HashSet, sync::Arc, time::Duration};

use async_trait::async_trait;
use model::item::{ShareableItem, ShareableItemType};
use opensearch_client::{
    OpensearchClient,
    media::{MediaKnnQuery, MediaSegmentHit},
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
        document_ids: &[String],
    ) -> Result<HashSet<String>, MediaSearchError> {
        if document_ids.is_empty() {
            return Ok(HashSet::new());
        }
        quewd_db_client::item_access::validate_user_accessible_items(
            &self.0,
            user_id,
            document_ids
                .iter()
                .map(|id| ShareableItem {
                    item_id: id.clone(),
                    item_type: ShareableItemType::Document,
                })
                .collect(),
        )
        .await
        .map(|items| items.into_iter().map(|i| i.item_id).collect())
        .map_err(|e| MediaSearchError::Backend(e.to_string()))
    }
}
