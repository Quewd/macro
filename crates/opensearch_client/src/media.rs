//! Media (image and video segment) vectors: the index mapping, bulk writes and
//! the access-filtered nearest-neighbour search.
//!
//! The media index is not one of the [`models_opensearch::SearchIndex`]
//! aliases: its name comes from configuration, so existing search never
//! depends on it existing. Needs the OpenSearch `opensearch-knn` plugin.
use crate::{
    OpensearchClient, Result,
    error::{OpensearchClientError, OpensearchOperation},
    retry::resend_on_lost_connection,
    upsert::{self, BulkUpsertResult},
};

/// Most shared document ids one query carries. OpenSearch refuses a `terms`
/// list past `index.max_terms_count` (65,536 by default). Past this many the
/// extra ids are left out, so a query fails closed: fewer results, never one
/// the caller may not see.
pub const MAX_SHARED_DOCUMENT_IDS: usize = 60_000;

/// One segment as stored.
#[derive(Debug, Clone, serde::Serialize)]
pub struct MediaSegmentDoc {
    /// Id the segment is stored under; the same segment always has the same id.
    #[serde(skip)]
    pub id: String,
    /// The Quewd document (file) the media belongs to.
    pub document_id: String,
    /// The document's owner when the segment was written.
    pub owner_id: String,
    /// Embedding model.
    pub model_id: String,
    /// Hash of the file content the vector came from.
    pub content_hash: String,
    /// Segment start in milliseconds; 0 for an image.
    pub segment_start_ms: u64,
    /// Segment end in milliseconds; 0 for an image.
    pub segment_end_ms: u64,
    /// L2-normalised vector.
    pub embedding: Vec<f32>,
}

/// Who may see which segments. A segment is visible when its document is
/// owned by `owner_id` or is one of `shared_document_ids`.
#[derive(Debug, Clone)]
pub struct MediaAccess {
    /// The caller.
    pub owner_id: String,
    /// Documents shared with the caller.
    pub shared_document_ids: Vec<String>,
}

/// A nearest-neighbour search.
#[derive(Debug, Clone)]
pub struct MediaKnnQuery {
    /// Index to search.
    pub index: String,
    /// Only segments of this model are compared.
    pub model_id: String,
    /// L2-normalised query vector.
    pub vector: Vec<f32>,
    /// Segments to return.
    pub k: usize,
    /// What the caller may see. Applied inside the search, before the `k`
    /// nearest are taken.
    pub access: MediaAccess,
}

/// A segment the search found.
#[derive(Debug, Clone, PartialEq)]
pub struct MediaSegmentHit {
    /// The document the segment belongs to.
    pub document_id: String,
    /// The document's owner when the segment was written.
    pub owner_id: String,
    /// Segment start in milliseconds; 0 for an image.
    pub segment_start_ms: u64,
    /// Segment end in milliseconds; 0 for an image.
    pub segment_end_ms: u64,
    /// Cosine similarity to the query, -1 to 1.
    pub similarity: f32,
}

/// The index settings and mappings for vectors of `dim` dimensions.
///
/// Lucene HNSW with cosine similarity: it filters during the graph walk, so the
/// access filter decides which segments compete for the `k` places.
pub fn media_index_body(dim: usize) -> serde_json::Value {
    serde_json::json!({
        "settings": {
            "index": { "knn": true, "number_of_shards": 1, "number_of_replicas": 0 }
        },
        "mappings": {
            "dynamic": "strict",
            "properties": {
                "document_id": { "type": "keyword" },
                "owner_id": { "type": "keyword" },
                "model_id": { "type": "keyword" },
                "content_hash": { "type": "keyword" },
                "segment_start_ms": { "type": "long" },
                "segment_end_ms": { "type": "long" },
                "embedding": {
                    "type": "knn_vector",
                    "dimension": dim,
                    "space_type": "cosinesimil",
                    "method": {
                        "name": "hnsw",
                        "engine": "lucene",
                        "parameters": { "m": 16, "ef_construction": 128 }
                    }
                }
            }
        }
    })
}

/// The access clause: owned by the caller, or shared with them.
fn access_clause(access: &MediaAccess) -> serde_json::Value {
    let mut should = vec![serde_json::json!({ "term": { "owner_id": access.owner_id } })];
    if !access.shared_document_ids.is_empty() {
        let ids: Vec<&String> = access
            .shared_document_ids
            .iter()
            .take(MAX_SHARED_DOCUMENT_IDS)
            .collect();
        should.push(serde_json::json!({ "terms": { "document_id": ids } }));
    }
    serde_json::json!({ "bool": { "should": should, "minimum_should_match": 1 } })
}

/// The request body of a nearest-neighbour search. The filter sits inside the
/// `knn` clause, so it narrows what competes for the `k` places. A filter
/// outside it would take the `k` nearest of everyone's media first, and could
/// leave the caller with nothing.
pub fn knn_query_body(query: &MediaKnnQuery) -> serde_json::Value {
    serde_json::json!({
        "size": query.k,
        "_source": ["document_id", "owner_id", "segment_start_ms", "segment_end_ms"],
        "query": {
            "knn": {
                "embedding": {
                    "vector": query.vector,
                    "k": query.k,
                    "filter": { "bool": { "filter": [
                        { "term": { "model_id": query.model_id } },
                        access_clause(&query.access),
                    ] } }
                }
            }
        }
    })
}

/// Reads the hits of a search response. Cosine similarity comes back as
/// `(1 + cos) / 2`.
pub fn parse_knn_hits(body: &serde_json::Value) -> Vec<MediaSegmentHit> {
    body["hits"]["hits"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|hit| {
            let source = &hit["_source"];
            Some(MediaSegmentHit {
                document_id: source["document_id"].as_str()?.to_owned(),
                owner_id: source["owner_id"].as_str()?.to_owned(),
                segment_start_ms: source["segment_start_ms"].as_u64()?,
                segment_end_ms: source["segment_end_ms"].as_u64()?,
                similarity: hit["_score"].as_f64()? as f32 * 2.0 - 1.0,
            })
        })
        .collect()
}

async fn bulk_upsert(
    client: &opensearch::OpenSearch,
    index: &str,
    docs: &[MediaSegmentDoc],
) -> Result<BulkUpsertResult> {
    if docs.is_empty() {
        return Ok(BulkUpsertResult::default());
    }
    let mut body = Vec::with_capacity(docs.len() * 2);
    for doc in docs {
        body.push(serde_json::json!({ "index": { "_id": doc.id } }).to_string());
        body.push(serde_json::to_string(doc).map_err(|e| {
            OpensearchClientError::SerializationFailed {
                details: e.to_string(),
                operation: OpensearchOperation::BulkUpsertMediaSegments,
            }
        })?);
    }
    upsert::bulk_upsert_to_index(
        client,
        index,
        body,
        OpensearchOperation::BulkUpsertMediaSegments,
    )
    .await
}

async fn knn_search(
    client: &opensearch::OpenSearch,
    query: &MediaKnnQuery,
) -> Result<Vec<MediaSegmentHit>> {
    let operation = OpensearchOperation::SearchMedia;
    let response = client
        .search(opensearch::SearchParts::Index(&[&query.index]))
        .body(knn_query_body(query))
        .send()
        .await
        .map_err(|e| OpensearchClientError::request_failed(operation, &e))?;
    if !response.status_code().is_success() {
        let details = response
            .text()
            .await
            .map_err(|e| OpensearchClientError::deserialization_failed(operation, &e))?;
        return Err(OpensearchClientError::Unknown { details, operation });
    }
    let body: serde_json::Value = response
        .json()
        .await
        .map_err(|e| OpensearchClientError::deserialization_failed(operation, &e))?;
    Ok(parse_knn_hits(&body))
}

impl OpensearchClient {
    /// Writes media segments to `index`, replacing any stored under the same id.
    #[tracing::instrument(skip(self, docs), fields(count = docs.len()), err)]
    pub async fn bulk_upsert_media_segments(
        &self,
        index: &str,
        docs: &[MediaSegmentDoc],
    ) -> Result<BulkUpsertResult> {
        resend_on_lost_connection(|| bulk_upsert(&self.inner, index, docs)).await
    }

    /// The `k` segments nearest the query vector among those the caller may see.
    #[tracing::instrument(skip_all, fields(k = query.k), err)]
    pub async fn search_media_segments(
        &self,
        query: &MediaKnnQuery,
    ) -> Result<Vec<MediaSegmentHit>> {
        resend_on_lost_connection(|| knn_search(&self.inner, query)).await
    }

    /// Creates the media index for `dim`-dimensional vectors if it is missing.
    /// Run once at rollout, never at startup.
    pub async fn create_media_index(&self, index: &str, dim: usize) -> anyhow::Result<()> {
        self.ensure_index_exists(index, media_index_body(dim)).await
    }

    /// Whether the media index exists.
    pub async fn media_index_exists(&self, index: &str) -> anyhow::Result<bool> {
        let response = self
            .inner
            .indices()
            .exists(opensearch::indices::IndicesExistsParts::Index(&[index]))
            .send()
            .await?;
        Ok(response.status_code().is_success())
    }

    /// Deletes the segments of `document_id` and `model_id` embedded from other
    /// content than `content_hash`: the file changed and they are stale.
    #[tracing::instrument(skip(self), err)]
    pub async fn delete_stale_media_segments(
        &self,
        index: &str,
        document_id: &str,
        model_id: &str,
        content_hash: &str,
    ) -> Result<()> {
        let operation = OpensearchOperation::BulkUpsertMediaSegments;
        resend_on_lost_connection(|| async {
            let response = self
                .inner
                .delete_by_query(opensearch::DeleteByQueryParts::Index(&[index]))
                .body(serde_json::json!({ "query": { "bool": {
                    "filter": [
                        { "term": { "document_id": document_id } },
                        { "term": { "model_id": model_id } },
                    ],
                    "must_not": [{ "term": { "content_hash": content_hash } }],
                } } }))
                .send()
                .await
                .map_err(|e| OpensearchClientError::request_failed(operation, &e))?;
            if !response.status_code().is_success() {
                let details = response
                    .text()
                    .await
                    .map_err(|e| OpensearchClientError::deserialization_failed(operation, &e))?;
                return Err(OpensearchClientError::Unknown { details, operation });
            }
            Ok(())
        })
        .await
    }

    /// Deletes every segment of a document, for when the document is deleted.
    #[tracing::instrument(skip(self), err)]
    pub async fn delete_media_segments_of_document(
        &self,
        index: &str,
        document_id: &str,
    ) -> Result<()> {
        let operation = OpensearchOperation::BulkUpsertMediaSegments;
        resend_on_lost_connection(|| async {
            let response = self
                .inner
                .delete_by_query(opensearch::DeleteByQueryParts::Index(&[index]))
                .body(serde_json::json!({ "query": { "term": { "document_id": document_id } } }))
                .send()
                .await
                .map_err(|e| OpensearchClientError::request_failed(operation, &e))?;
            if !response.status_code().is_success() {
                let details = response
                    .text()
                    .await
                    .map_err(|e| OpensearchClientError::deserialization_failed(operation, &e))?;
                return Err(OpensearchClientError::Unknown { details, operation });
            }
            Ok(())
        })
        .await
    }
}

#[cfg(test)]
mod test;
