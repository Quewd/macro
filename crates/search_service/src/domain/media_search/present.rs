//! Turns media matches into the document results the app's search already
//! shows, with the matching time beside each.
use std::collections::HashMap;

use models_search::{
    SearchHighlight,
    document::{
        DocumentMetadata, DocumentSearchResponseItem, DocumentSearchResponseItemWithMetadata,
        DocumentSearchResult,
    },
    unified::UnifiedSearchResponseItem,
};
use quewd_db_client::document::get_document_history::DocumentHistoryInfo;

use super::{MediaDocumentMatch, MediaSegmentMatch};
use opensearch_client::media::MediaKind;

/// One document result per match, from what the database knows of the
/// document. A match whose document is gone, trashed, or has no UUID id is
/// left out.
pub fn media_document_items(
    matches: Vec<MediaDocumentMatch>,
    documents: &HashMap<String, DocumentHistoryInfo>,
) -> Vec<DocumentSearchResponseItemWithMetadata> {
    matches
        .into_iter()
        .filter(|found| found.kind == MediaKind::Document)
        .filter_map(|found| {
            let info = documents
                .get(&found.document_id)
                .filter(|info| info.deleted_at.is_none())?
                .clone();
            let id = uuid::Uuid::parse_str(&found.document_id).ok()?;
            let results = found
                .segments
                .iter()
                .map(|segment| DocumentSearchResult {
                    node_id: None,
                    highlight: SearchHighlight::default(),
                    raw_content: None,
                    score: Some(f64::from(segment.similarity)),
                    media_start_ms: Some(segment.start_ms),
                    media_end_ms: Some(segment.end_ms),
                })
                .collect();
            Some(DocumentSearchResponseItemWithMetadata {
                metadata: Some(DocumentMetadata {
                    created_at: info.created_at,
                    updated_at: info.updated_at,
                    viewed_at: info.viewed_at,
                    project_id: info.project_id.clone(),
                    deleted_at: info.deleted_at,
                }),
                properties: None,
                extra: DocumentSearchResponseItem {
                    id,
                    name: info.file_name.clone(),
                    document_id: id,
                    document_name: info.file_name,
                    owner_id: info.owner,
                    file_type: info.file_type,
                    sub_type: info.sub_type,
                    document_search_results: results,
                },
            })
        })
        .collect()
}

/// Adds media results to a page of unified results. A document the page
/// already holds gains the matching times beside its text matches; any other
/// is added as a document result. Existing results keep their order.
pub fn merge_media_into_results(
    results: &mut Vec<UnifiedSearchResponseItem>,
    media: Vec<DocumentSearchResponseItemWithMetadata>,
) {
    for item in media {
        let existing = results.iter_mut().find_map(|r| match r {
            UnifiedSearchResponseItem::Document(d)
                if d.extra.document_id == item.extra.document_id =>
            {
                Some(d)
            }
            _ => None,
        });
        match existing {
            Some(d) => d
                .extra
                .document_search_results
                .extend(item.extra.document_search_results),
            None => results.push(UnifiedSearchResponseItem::Document(item)),
        }
    }
}

/// Whether a unified query is plain words a picture could match: no operator
/// (`type:pdf`, `from:me`), no minus word, no quoted phrase.
pub fn is_plain_words(query: &str) -> bool {
    let q = query.trim();
    !q.is_empty()
        && !q.contains(':')
        && !q.contains('"')
        && !q.split_whitespace().any(|w| w.starts_with('-'))
}

/// An imported quewd.com file whose media matches. Not a V2 document: the app
/// opens it through its legacy file id (`/quewd/file-url?fileId=`).
#[derive(Debug, Clone, PartialEq, serde::Serialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct QuewdFileMediaItem {
    /// The legacy quewd.com file id.
    pub file_id: String,
    /// File name.
    pub name: String,
    /// MIME type, when known.
    pub mime: Option<String>,
    /// Size in bytes, 0 when unknown.
    pub size: u64,
    /// Best similarity among the matching moments.
    pub score: f32,
    /// Matching moments, best first.
    pub segments: Vec<QuewdFileSegment>,
}

/// Where in a file the match is.
#[derive(Debug, Clone, PartialEq, serde::Serialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct QuewdFileSegment {
    /// Start in milliseconds; 0 for an image.
    pub start_ms: u64,
    /// End in milliseconds; 0 for an image.
    pub end_ms: u64,
    /// Cosine similarity to the query.
    pub similarity: f32,
}

impl From<&MediaSegmentMatch> for QuewdFileSegment {
    fn from(s: &MediaSegmentMatch) -> Self {
        Self {
            start_ms: s.start_ms,
            end_ms: s.end_ms,
            similarity: s.similarity,
        }
    }
}

/// The imported-file matches, named from what the link rows say. A match
/// whose link is gone (`files` has no row) is left out.
pub fn quewd_file_items(
    matches: &[MediaDocumentMatch],
    files: &HashMap<String, crate::outbound::media_search::QuewdFileInfo>,
) -> Vec<QuewdFileMediaItem> {
    matches
        .iter()
        .filter(|m| m.kind == MediaKind::QuewdFile)
        .filter_map(|m| {
            let info = files.get(&m.document_id)?;
            Some(QuewdFileMediaItem {
                file_id: m.document_id.clone(),
                name: info.name.clone(),
                mime: info.mime.clone(),
                size: info.size,
                score: m.similarity,
                segments: m.segments.iter().map(Into::into).collect(),
            })
        })
        .collect()
}
