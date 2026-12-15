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
/// list past `index.max_terms_count` (65,536 by default). A search past this
/// many is refused with an error, never run on a shortened list: it must not
/// quietly search only part of a person's files.
pub const MAX_SHARED_DOCUMENT_IDS: usize = 60_000;

/// What a segment's file is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MediaKind {
    /// A native document; `document_id` is its UUID and access is the
    /// document's own (owned or shared).
    Document,
    /// A file imported from quewd.com; `document_id` is the legacy file id and
    /// only the owner the import filed it under may see it.
    QuewdFile,
}

impl MediaKind {
    /// The value stored in `entity_kind`.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Document => "document",
            Self::QuewdFile => "quewd_file",
        }
    }

    fn parse(value: &str) -> Option<Self> {
        match value {
            "document" => Some(Self::Document),
            "quewd_file" => Some(Self::QuewdFile),
            _ => None,
        }
    }
}

/// One segment as stored.
#[derive(Debug, Clone, serde::Serialize)]
pub struct MediaSegmentDoc {
    /// Id the segment is stored under; the same segment always has the same id.
    #[serde(skip)]
    pub id: String,
    /// The Quewd document (file) the media belongs to.
    pub document_id: String,
    /// Whether it is a native document or an imported quewd.com file.
    pub entity_kind: MediaKind,
    /// The document's owner when the segment was written; for an imported
    /// file, the owner key the import filed it under.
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
    /// What kind of file it is.
    pub kind: MediaKind,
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
                "entity_kind": { "type": "keyword" },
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

/// Whether a live `mappings` object is the media mapping for `dim`.
pub fn check_media_mapping(
    mappings: &serde_json::Value,
    dim: usize,
) -> std::result::Result<(), String> {
    let strict = mappings["dynamic"].as_str() == Some("strict");
    if !strict {
        return Err("mapping is not strict".into());
    }
    let props = &mappings["properties"];
    for field in [
        "document_id",
        "entity_kind",
        "owner_id",
        "model_id",
        "content_hash",
    ] {
        if props[field]["type"].as_str() != Some("keyword") {
            return Err(format!("{field} is not a keyword field"));
        }
    }
    for field in ["segment_start_ms", "segment_end_ms"] {
        if props[field]["type"].as_str() != Some("long") {
            return Err(format!("{field} is not a long field"));
        }
    }
    let v = &props["embedding"];
    if v["type"].as_str() != Some("knn_vector") {
        return Err("embedding is not a knn_vector".into());
    }
    if v["dimension"].as_u64() != Some(dim as u64) {
        return Err(format!(
            "embedding dimension is {}, expected {dim}",
            v["dimension"]
        ));
    }
    let method = &v["method"];
    if method["engine"].as_str() != Some("lucene")
        || method["name"].as_str() != Some("hnsw")
        || (v["space_type"].as_str().or(method["space_type"].as_str()) != Some("cosinesimil"))
    {
        return Err("embedding is not lucene hnsw cosinesimil".into());
    }
    Ok(())
}

/// The access clause. A native document is visible when the caller owns it or
/// it is shared with them; an imported quewd.com file only when the caller is
/// the owner it was filed under. The kind is part of every branch, so one
/// kind's ids can never open the other's.
fn access_clause(access: &MediaAccess) -> serde_json::Value {
    let mut should = vec![
        serde_json::json!({ "bool": { "filter": [
            { "term": { "entity_kind": MediaKind::Document.as_str() } },
            { "term": { "owner_id": access.owner_id } },
        ] } }),
        serde_json::json!({ "bool": { "filter": [
            { "term": { "entity_kind": MediaKind::QuewdFile.as_str() } },
            { "term": { "owner_id": access.owner_id } },
        ] } }),
    ];
    if !access.shared_document_ids.is_empty() {
        let ids = &access.shared_document_ids;
        should.push(serde_json::json!({ "bool": { "filter": [
            { "term": { "entity_kind": MediaKind::Document.as_str() } },
            { "terms": { "document_id": ids } },
        ] } }));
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
        "_source": ["document_id", "entity_kind", "owner_id", "segment_start_ms", "segment_end_ms"],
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
                kind: MediaKind::parse(source["entity_kind"].as_str()?)?,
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
    if query.access.shared_document_ids.len() > MAX_SHARED_DOCUMENT_IDS {
        return Err(OpensearchClientError::Unknown {
            details: format!(
                "{} shared documents is more than the {MAX_SHARED_DOCUMENT_IDS} a media search filters on",
                query.access.shared_document_ids.len()
            ),
            operation,
        });
    }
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

    /// Checks the live mapping of `index` is the one `media_index_body(dim)`
    /// builds: strict, a `dim`-wide lucene cosine knn vector, and every field
    /// the access filter uses. Fails with what is wrong.
    pub async fn verify_media_index(&self, index: &str, dim: usize) -> anyhow::Result<()> {
        let response = self
            .inner
            .indices()
            .get_mapping(opensearch::indices::IndicesGetMappingParts::Index(&[index]))
            .send()
            .await?;
        if !response.status_code().is_success() {
            anyhow::bail!("index {index} has no readable mapping");
        }
        let body: serde_json::Value = response.json().await?;
        check_media_mapping(&body[index]["mappings"], dim)
            .map_err(|e| anyhow::anyhow!("index {index}: {e}"))
    }

    /// Makes written segments searchable now. Searches see them within a
    /// second on their own; tests and the importer's end do not wait.
    pub async fn refresh_media_index(&self, index: &str) -> anyhow::Result<()> {
        self.inner
            .indices()
            .refresh(opensearch::indices::IndicesRefreshParts::Index(&[index]))
            .send()
            .await?
            .error_for_status_code()?;
        Ok(())
    }

    /// Deletes the media index and every segment in it. The rollback step.
    pub async fn delete_media_index(&self, index: &str) -> anyhow::Result<()> {
        self.inner
            .indices()
            .delete(opensearch::indices::IndicesDeleteParts::Index(&[index]))
            .send()
            .await?
            .error_for_status_code()?;
        Ok(())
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

    /// Deletes every segment of one file: `document_id` of `kind` filed under
    /// `owner_id`. For a file that is gone, trashed, unlinked or moved.
    #[tracing::instrument(skip(self), err)]
    pub async fn delete_media_segments_of_file(
        &self,
        index: &str,
        kind: MediaKind,
        document_id: &str,
        owner_id: &str,
    ) -> Result<()> {
        let operation = OpensearchOperation::BulkUpsertMediaSegments;
        resend_on_lost_connection(|| async {
            let response = self
                .inner
                .delete_by_query(opensearch::DeleteByQueryParts::Index(&[index]))
                .refresh(true)
                .body(serde_json::json!({ "query": { "bool": { "filter": [
                    { "term": { "document_id": document_id } },
                    { "term": { "entity_kind": kind.as_str() } },
                    { "term": { "owner_id": owner_id } },
                ] } } }))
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

    /// One page of the distinct files in the index, for reconciling against
    /// the database. Pass the returned cursor to get the next page; `None`
    /// cursor means that was the last page.
    pub async fn list_media_files(
        &self,
        index: &str,
        after: Option<serde_json::Value>,
        page: usize,
    ) -> anyhow::Result<(Vec<(MediaKind, String, String)>, Option<serde_json::Value>)> {
        let mut composite = serde_json::json!({
            "size": page,
            "sources": [
                { "id": { "terms": { "field": "document_id" } } },
                { "kind": { "terms": { "field": "entity_kind" } } },
                { "owner": { "terms": { "field": "owner_id" } } },
            ],
        });
        if let Some(after) = after {
            composite["after"] = after;
        }
        let response = self
            .inner
            .search(opensearch::SearchParts::Index(&[index]))
            .body(serde_json::json!({
                "size": 0,
                "aggs": { "files": { "composite": composite } },
            }))
            .send()
            .await?;
        if !response.status_code().is_success() {
            anyhow::bail!("listing media files failed: {}", response.text().await?);
        }
        let body: serde_json::Value = response.json().await?;
        let files = &body["aggregations"]["files"];
        let rows = files["buckets"]
            .as_array()
            .map(|buckets| {
                buckets
                    .iter()
                    .filter_map(|b| {
                        let key = &b["key"];
                        Some((
                            MediaKind::parse(key["kind"].as_str()?)?,
                            key["id"].as_str()?.to_owned(),
                            key["owner"].as_str()?.to_owned(),
                        ))
                    })
                    .collect()
            })
            .unwrap_or_default();
        let next = (rows_len(&files["buckets"]) == page)
            .then(|| files["after_key"].clone())
            .filter(|k| !k.is_null());
        Ok((rows, next))
    }
}

#[cfg(test)]
mod test;

fn rows_len(buckets: &serde_json::Value) -> usize {
    buckets.as_array().map_or(0, Vec::len)
}
