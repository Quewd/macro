//! Loads embedding records (JSONL, one image or video segment per line) into
//! the media index.
//!
//! Each line is checked against the index's model, the document's owner is
//! read from the database, and segments are written in batches under ids that
//! make a second import of the same file a no-op. Lines that are refused, and
//! documents that no longer exist or are in the trash, are counted and listed;
//! they never stop the import.
use std::{collections::HashMap, io::BufRead};

use async_trait::async_trait;
use embedding::entity::{MediaModel, MediaSegmentRecord, parse_jsonl_line};
use opensearch_client::media::MediaSegmentDoc;

/// Segments written per request.
pub const BATCH_SIZE: usize = 500;
/// Refused lines kept in the summary.
const KEPT_REJECTIONS: usize = 20;

/// Who owns each document, for documents that exist and are not trashed.
#[async_trait]
pub trait DocumentOwners: Send + Sync {
    /// Maps each of `document_ids` that exists, untrashed, to its owner.
    async fn owners(&self, document_ids: &[String]) -> anyhow::Result<HashMap<String, String>>;
}

/// Where segments are written.
#[async_trait]
pub trait SegmentSink: Send + Sync {
    /// Writes `docs`, replacing any stored under the same ids.
    async fn write(&self, docs: Vec<MediaSegmentDoc>) -> anyhow::Result<()>;
    /// Removes the segments of `document_id` that were embedded from other
    /// content than `content_hash`: the file changed, and those are stale.
    async fn prune_other_versions(
        &self,
        document_id: &str,
        model_id: &str,
        content_hash: &str,
    ) -> anyhow::Result<()>;
}

/// What an import did.
#[derive(Debug, Default, PartialEq)]
pub struct ImportSummary {
    /// Lines read, blank ones not counted.
    pub read: usize,
    /// Segments written (or that would be, on a dry run).
    pub written: usize,
    /// Lines refused: not a record, or not the index's model or size.
    pub rejected: usize,
    /// Segments of documents that are gone or trashed.
    pub unknown_document: usize,
    /// The first refused lines: (line number, reason).
    pub first_rejections: Vec<(usize, String)>,
}

/// Imports every line of `reader`. With `dry_run` nothing is written.
pub async fn import_jsonl(
    reader: impl BufRead,
    model: &MediaModel,
    owners: &dyn DocumentOwners,
    sink: &dyn SegmentSink,
    dry_run: bool,
) -> anyhow::Result<ImportSummary> {
    let mut summary = ImportSummary::default();
    let mut batch: Vec<MediaSegmentRecord> = Vec::with_capacity(BATCH_SIZE);
    for (index, line) in reader.lines().enumerate() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        summary.read += 1;
        match parse_jsonl_line(&line).and_then(|r| r.validate(model).map(|()| r)) {
            Ok(record) => batch.push(record),
            Err(error) => {
                summary.rejected += 1;
                if summary.first_rejections.len() < KEPT_REJECTIONS {
                    summary
                        .first_rejections
                        .push((index + 1, error.to_string()));
                }
            }
        }
        if batch.len() >= BATCH_SIZE {
            flush(&mut batch, owners, sink, dry_run, &mut summary).await?;
        }
    }
    flush(&mut batch, owners, sink, dry_run, &mut summary).await?;
    Ok(summary)
}

async fn flush(
    batch: &mut Vec<MediaSegmentRecord>,
    owners: &dyn DocumentOwners,
    sink: &dyn SegmentSink,
    dry_run: bool,
    summary: &mut ImportSummary,
) -> anyhow::Result<()> {
    if batch.is_empty() {
        return Ok(());
    }
    let mut ids: Vec<String> = batch.iter().map(|r| r.document_id.clone()).collect();
    ids.sort();
    ids.dedup();
    let owners = owners.owners(&ids).await?;
    let mut docs = Vec::with_capacity(batch.len());
    for record in batch.drain(..) {
        let Some(owner) = owners.get(&record.document_id) else {
            summary.unknown_document += 1;
            continue;
        };
        docs.push(MediaSegmentDoc {
            id: record.index_id(),
            document_id: record.document_id,
            owner_id: owner.clone(),
            model_id: record.model_id,
            content_hash: record.content_hash,
            segment_start_ms: record.segment_start_ms,
            segment_end_ms: record.segment_end_ms,
            embedding: record.embedding,
        });
    }
    summary.written += docs.len();
    if !dry_run && !docs.is_empty() {
        let mut versions: Vec<(String, String, String)> = docs
            .iter()
            .map(|d| {
                (
                    d.document_id.clone(),
                    d.model_id.clone(),
                    d.content_hash.clone(),
                )
            })
            .collect();
        versions.sort();
        versions.dedup();
        sink.write(docs).await?;
        for (document_id, model_id, content_hash) in versions {
            sink.prune_other_versions(&document_id, &model_id, &content_hash)
                .await?;
        }
    }
    Ok(())
}
