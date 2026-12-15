//! Loads media embedding records into the media index.
//!
//! ```text
//! MEDIA_SEARCH_INDEX=... MEDIA_MODEL_ID=... MEDIA_EMBEDDING_DIM=... \
//! OPENSEARCH_URL=... OPENSEARCH_USERNAME=... OPENSEARCH_PASSWORD=... DATABASE_URL=... \
//! media_embeddings_import --file records.jsonl [--dry-run] [--create-index]
//! ```
//! `--create-index` creates the index when it is missing. Writing nothing is
//! what `--dry-run` does: records are read, checked and counted only.
use std::{collections::HashMap, io::BufReader, sync::Arc};

use anyhow::{Context, bail};
use async_trait::async_trait;
use embedding::entity::MediaModel;
use opensearch_client::{
    OpensearchClient,
    media::{MediaKind, MediaSegmentDoc},
};
use search_service::{
    media_import::{
        DocumentOwners, IndexedFiles, SegmentRemover, SegmentSink, import_jsonl, reconcile,
    },
    media_search::MediaSearchConfig,
};

struct PgOwners(sqlx::PgPool);

#[async_trait]
impl DocumentOwners for PgOwners {
    async fn owners(&self, ids: &[String]) -> anyhow::Result<HashMap<String, (MediaKind, String)>> {
        // Native documents have UUID ids; imported quewd.com files carry the
        // legacy id. An id is looked up as a document first; only an id that
        // is not one is looked up as an imported file, so the two never mix.
        let uuids: Vec<String> = ids
            .iter()
            .filter(|id| uuid::Uuid::parse_str(id).is_ok())
            .cloned()
            .collect();
        let mut found: HashMap<String, (MediaKind, String)> = HashMap::new();
        if !uuids.is_empty() {
            let info = quewd_db_client::document::get_document_history::get_document_history_info(
                &self.0, "", &uuids,
            )
            .await?;
            found.extend(
                info.into_iter()
                    .filter(|(_, d)| d.deleted_at.is_none())
                    .map(|(id, d)| (id, (MediaKind::Document, d.owner))),
            );
        }
        let legacy: Vec<String> = ids
            .iter()
            .filter(|id| !found.contains_key(*id) && uuid::Uuid::parse_str(id).is_err())
            .cloned()
            .collect();
        let files =
            search_service::media_search_adapters::quewd_file_owners(&self.0, &legacy).await?;
        found.extend(
            files
                .into_iter()
                .map(|(id, owner)| (id, (MediaKind::QuewdFile, owner))),
        );
        Ok(found)
    }
}

struct OpenSearchSink {
    client: Arc<OpensearchClient>,
    index: String,
}

#[async_trait]
impl SegmentSink for OpenSearchSink {
    async fn write(&self, docs: Vec<MediaSegmentDoc>) -> anyhow::Result<()> {
        self.client
            .bulk_upsert_media_segments(&self.index, &docs)
            .await?;
        Ok(())
    }

    async fn prune_other_versions(
        &self,
        document_id: &str,
        model_id: &str,
        content_hash: &str,
    ) -> anyhow::Result<()> {
        self.client
            .delete_stale_media_segments(&self.index, document_id, model_id, content_hash)
            .await?;
        Ok(())
    }
}

#[async_trait]
impl IndexedFiles for OpenSearchSink {
    async fn page(
        &self,
        after: Option<serde_json::Value>,
    ) -> anyhow::Result<(Vec<(MediaKind, String, String)>, Option<serde_json::Value>)> {
        self.client.list_media_files(&self.index, after, 500).await
    }
}

#[async_trait]
impl SegmentRemover for OpenSearchSink {
    async fn remove_file(&self, kind: MediaKind, id: &str, owner: &str) -> anyhow::Result<()> {
        self.client
            .delete_media_segments_of_file(&self.index, kind, id, owner)
            .await?;
        Ok(())
    }
}

fn env(name: &'static str) -> anyhow::Result<String> {
    quewd_env_var::read_env_var(name).with_context(|| format!("{name} is not set"))
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let dry_run = args.iter().any(|a| a == "--dry-run");
    let create_index = args.iter().any(|a| a == "--create-index");
    let reconcile_only = args.iter().any(|a| a == "--reconcile");
    let file = args
        .iter()
        .position(|a| a == "--file")
        .and_then(|i| args.get(i + 1));
    if file.is_none() && !reconcile_only {
        bail!(
            "usage: media_embeddings_import --file records.jsonl [--dry-run] [--create-index]\n       media_embeddings_import --reconcile [--dry-run]"
        );
    }
    let Some(config) = MediaSearchConfig::from_env() else {
        bail!("MEDIA_SEARCH_INDEX, MEDIA_MODEL_ID and MEDIA_EMBEDDING_DIM must be set");
    };
    let model = MediaModel {
        model_id: config.model_id.clone(),
        dim: config.dim,
    };

    let client = Arc::new(OpensearchClient::new(
        env("OPENSEARCH_URL")?,
        env("OPENSEARCH_USERNAME")?,
        env("OPENSEARCH_PASSWORD")?,
    )?);
    if create_index && !dry_run && !reconcile_only {
        client.create_media_index(&config.index, config.dim).await?;
    }
    // A write to a missing index would create one with the wrong mapping.
    if !client.media_index_exists(&config.index).await? {
        if dry_run && !reconcile_only {
            println!("dry run: index {} does not exist yet", config.index);
        } else {
            bail!(
                "index {} does not exist; run with --create-index first",
                config.index
            );
        }
    } else {
        // The index must have exactly the mapping the access filter relies on.
        client.verify_media_index(&config.index, config.dim).await?;
    }
    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(2)
        .connect(&env("DATABASE_URL")?)
        .await?;
    let owners = PgOwners(pool);
    let sink = OpenSearchSink {
        client,
        index: config.index,
    };

    if reconcile_only {
        let summary = reconcile(&sink, &owners, &sink, dry_run).await?;
        println!(
            "{}checked {} files, {} {}",
            if dry_run { "dry run: " } else { "" },
            summary.checked,
            summary.removed.len(),
            if dry_run {
                "would be removed"
            } else {
                "removed"
            }
        );
        for (kind, id, owner) in summary.removed.iter().take(20) {
            println!("  {} {id} (owner {owner})", kind.as_str());
        }
        return Ok(());
    }

    let file = file.expect("checked above");
    let reader = BufReader::new(std::fs::File::open(file).with_context(|| format!("open {file}"))?);
    let summary = import_jsonl(reader, &model, &owners, &sink, dry_run).await?;

    println!(
        "{}read {} written {} rejected {} unknown_document {}",
        if dry_run { "dry run: " } else { "" },
        summary.read,
        summary.written,
        summary.rejected,
        summary.unknown_document
    );
    for (line, why) in &summary.first_rejections {
        println!("  line {line}: {why}");
    }
    if summary.rejected > 0 {
        std::process::exit(2);
    }
    Ok(())
}
