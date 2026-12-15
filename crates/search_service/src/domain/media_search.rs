//! Search over what images and videos show.
//!
//! The query text is encoded into the space the media vectors live in, the
//! nearest segments are found among those the caller may see, and segments are
//! grouped under their document. Everything that talks to a service sits
//! behind a trait, so the rules here run without one.
use std::collections::{HashMap, HashSet};

use async_trait::async_trait;
use opensearch_client::media::{MediaAccess, MediaKnnQuery, MediaSegmentHit};

pub mod present;

/// Longest query text sent to the encoder, in characters.
pub const MAX_QUERY_CHARS: usize = 300;
/// Fewest characters worth encoding.
pub const MIN_QUERY_CHARS: usize = 3;
/// Segments asked of the index per document wanted. Several segments of one
/// video can fill the nearest places.
const SEGMENTS_PER_DOCUMENT: usize = 8;
/// Most segments asked of the index.
const MAX_SEGMENTS: usize = 200;
/// Segments reported per document.
pub const SEGMENTS_REPORTED: usize = 3;
/// How far from 1.0 an encoded vector's norm may be before it is refused.
const NORM_TOLERANCE: f32 = 1e-2;

/// What media search is set up for.
#[derive(Debug, Clone)]
pub struct MediaSearchConfig {
    /// Index holding the segments.
    pub index: String,
    /// Model the segments were embedded with.
    pub model_id: String,
    /// Length of the model's vectors.
    pub dim: usize,
    /// Segments less similar than this to the query are dropped.
    pub min_similarity: f32,
}

impl MediaSearchConfig {
    /// Reads the configuration from `MEDIA_SEARCH_INDEX`, `MEDIA_MODEL_ID`,
    /// `MEDIA_EMBEDDING_DIM` and, optionally, `MEDIA_MIN_SIMILARITY`. Media
    /// search is off (`None`) unless the first three are set and valid.
    pub fn from_env() -> Option<Self> {
        let index = non_empty_env("MEDIA_SEARCH_INDEX")?;
        let model_id = non_empty_env("MEDIA_MODEL_ID")?;
        let dim = non_empty_env("MEDIA_EMBEDDING_DIM")?
            .parse::<usize>()
            .ok()?;
        if dim == 0 {
            return None;
        }
        let min_similarity = non_empty_env("MEDIA_MIN_SIMILARITY")
            .and_then(|v| v.parse::<f32>().ok())
            .unwrap_or(f32::NEG_INFINITY);
        Some(Self {
            index,
            model_id,
            dim,
            min_similarity,
        })
    }
}

fn non_empty_env(name: &'static str) -> Option<String> {
    quewd_env_var::optional_read_env_var(name)
        .ok()
        .flatten()
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

/// Why a media search could not run. None of these is the caller's mistake
/// except [`MediaSearchError::QueryTooShort`].
#[derive(Debug, thiserror::Error)]
pub enum MediaSearchError {
    /// Too little text to search for.
    #[error("query is too short")]
    QueryTooShort,
    /// The encoder did not answer a usable vector.
    #[error("query encoder failed: {0}")]
    Encoder(String),
    /// The index or the database failed.
    #[error("media search failed: {0}")]
    Backend(String),
}

/// A query turned into a vector.
#[derive(Debug, Clone)]
pub struct EncodedQuery {
    /// Model that encoded it.
    pub model_id: String,
    /// The vector.
    pub vector: Vec<f32>,
}

/// Turns query text into a vector in the media vectors' space.
#[async_trait]
pub trait QueryEncoder: Send + Sync {
    /// Encodes `text`.
    async fn encode(&self, text: &str) -> Result<EncodedQuery, MediaSearchError>;
}

#[async_trait]
impl<T: QueryEncoder + ?Sized> QueryEncoder for std::sync::Arc<T> {
    async fn encode(&self, text: &str) -> Result<EncodedQuery, MediaSearchError> {
        (**self).encode(text).await
    }
}

/// The nearest-neighbour index.
#[async_trait]
pub trait MediaIndex: Send + Sync {
    /// The segments nearest the query among those its access allows.
    async fn nearest(&self, query: MediaKnnQuery)
    -> Result<Vec<MediaSegmentHit>, MediaSearchError>;
}

/// What the database says about who may see a document.
#[async_trait]
pub trait MediaAccessSource: Send + Sync {
    /// Documents shared with `user_id`, not counting their own.
    async fn shared_document_ids(&self, user_id: &str) -> Result<Vec<String>, MediaSearchError>;
    /// Of `document_ids`, those `user_id` may open now and that are not in the
    /// trash. Index data can be older than a share, a transfer or a delete.
    async fn visible_now(
        &self,
        user_id: &str,
        document_ids: &[String],
    ) -> Result<HashSet<String>, MediaSearchError>;
}

/// One matching moment of a document.
#[derive(Debug, Clone, PartialEq)]
pub struct MediaSegmentMatch {
    /// Start in milliseconds; 0 for an image.
    pub start_ms: u64,
    /// End in milliseconds; 0 for an image.
    pub end_ms: u64,
    /// Cosine similarity to the query.
    pub similarity: f32,
}

/// A document with matching media.
#[derive(Debug, Clone, PartialEq)]
pub struct MediaDocumentMatch {
    /// The document.
    pub document_id: String,
    /// Best similarity among its segments.
    pub similarity: f32,
    /// Its best segments, most similar first.
    pub segments: Vec<MediaSegmentMatch>,
}

/// The media search use case.
pub struct MediaSearchService<E, I, A> {
    /// Configuration.
    pub config: MediaSearchConfig,
    /// Query encoder.
    pub encoder: E,
    /// Segment index.
    pub index: I,
    /// Access source.
    pub access: A,
}

impl<E: QueryEncoder, I: MediaIndex, A: MediaAccessSource> MediaSearchService<E, I, A> {
    /// Finds up to `limit` documents whose images or video segments match `query`.
    pub async fn search(
        &self,
        user_id: &str,
        query: &str,
        limit: usize,
    ) -> Result<Vec<MediaDocumentMatch>, MediaSearchError> {
        let text = query.trim();
        let chars = text.chars().count();
        if !(MIN_QUERY_CHARS..=MAX_QUERY_CHARS).contains(&chars) || limit == 0 {
            return Err(MediaSearchError::QueryTooShort);
        }

        let encoded = self.encoder.encode(text).await?;
        let vector = checked_vector(encoded, &self.config)?;

        let shared = self.access.shared_document_ids(user_id).await?;
        let k = limit.saturating_mul(SEGMENTS_PER_DOCUMENT).min(MAX_SEGMENTS);
        let hits = self
            .index
            .nearest(MediaKnnQuery {
                index: self.config.index.clone(),
                model_id: self.config.model_id.clone(),
                vector,
                k,
                access: MediaAccess {
                    owner_id: user_id.to_owned(),
                    shared_document_ids: shared,
                },
            })
            .await?;

        let hits: Vec<_> = hits
            .into_iter()
            .filter(|h| h.similarity >= self.config.min_similarity)
            .collect();
        let ids: Vec<String> = unique_ids(&hits);
        // The index decided who may see what when the segments were written
        // and when the share list was read. The database has the last word.
        let visible = self.access.visible_now(user_id, &ids).await?;

        let mut matches = group_by_document(hits, &visible);
        matches.truncate(limit);
        Ok(matches)
    }
}

fn checked_vector(
    encoded: EncodedQuery,
    config: &MediaSearchConfig,
) -> Result<Vec<f32>, MediaSearchError> {
    if encoded.model_id != config.model_id {
        return Err(MediaSearchError::Encoder(format!(
            "encoder model {:?} is not the index model {:?}",
            encoded.model_id, config.model_id
        )));
    }
    if encoded.vector.len() != config.dim {
        return Err(MediaSearchError::Encoder(format!(
            "encoder returned {} dimensions, the index holds {}",
            encoded.vector.len(),
            config.dim
        )));
    }
    if encoded.vector.iter().any(|v| !v.is_finite()) {
        return Err(MediaSearchError::Encoder("vector is not finite".into()));
    }
    let norm = encoded.vector.iter().map(|v| v * v).sum::<f32>().sqrt();
    if norm < 1e-6 || (norm - 1.0).abs() > NORM_TOLERANCE {
        return Err(MediaSearchError::Encoder(format!(
            "vector is not L2-normalised (norm {norm})"
        )));
    }
    Ok(encoded.vector)
}

fn unique_ids(hits: &[MediaSegmentHit]) -> Vec<String> {
    let mut seen = HashSet::new();
    hits.iter()
        .filter(|h| seen.insert(h.document_id.as_str()))
        .map(|h| h.document_id.clone())
        .collect()
}

/// Groups segments under their documents, keeping the order of each
/// document's best segment, and drops documents that are not `visible`.
fn group_by_document(
    hits: Vec<MediaSegmentHit>,
    visible: &HashSet<String>,
) -> Vec<MediaDocumentMatch> {
    let mut order: Vec<String> = vec![];
    let mut by_doc: HashMap<String, Vec<MediaSegmentMatch>> = HashMap::new();
    for hit in hits {
        if !visible.contains(&hit.document_id) {
            continue;
        }
        let segments = by_doc.entry(hit.document_id.clone()).or_default();
        if segments.is_empty() {
            order.push(hit.document_id.clone());
        }
        segments.push(MediaSegmentMatch {
            start_ms: hit.segment_start_ms,
            end_ms: hit.segment_end_ms,
            similarity: hit.similarity,
        });
    }
    let mut matches: Vec<MediaDocumentMatch> = order
        .into_iter()
        .filter_map(|document_id| {
            let mut segments = by_doc.remove(&document_id)?;
            segments.sort_by(|a, b| b.similarity.total_cmp(&a.similarity));
            segments.truncate(SEGMENTS_REPORTED);
            Some(MediaDocumentMatch {
                similarity: segments.first()?.similarity,
                document_id,
                segments,
            })
        })
        .collect();
    matches.sort_by(|a, b| b.similarity.total_cmp(&a.similarity));
    matches
}
