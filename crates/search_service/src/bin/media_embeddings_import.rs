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
use opensearch_client::{OpensearchClient, media::MediaSegmentDoc};
use search_service::{
    media_import::{DocumentOwners, SegmentSink, import_jsonl},
    media_search::MediaSearchConfig,
};

struct PgOwners(sqlx::PgPool);

#[async_trait]
impl DocumentOwners for PgOwners {
    async fn owners(&self, ids: &[String]) -> anyhow::Result<HashMap<String, String>> {
        let info = quewd_db_client::document::get_document_history::get_document_history_info(
            &self.0, "", ids,
        )
        .await?;
        Ok(info
            .into_iter()
            .filter(|(_, d)| d.deleted_at.is_none())
            .map(|(id, d)| (id, d.owner))
            .collect())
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

fn env(name: &'static str) -> anyhow::Result<String> {
    quewd_env_var::read_env_var(name).with_context(|| format!("{name} is not set"))
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let dry_run = args.iter().any(|a| a == "--dry-run");
    let create_index = args.iter().any(|a| a == "--create-index");
    let Some(file) = args
        .iter()
        .position(|a| a == "--file")
        .and_then(|i| args.get(i + 1))
    else {
        bail!("usage: media_embeddings_import --file records.jsonl [--dry-run] [--create-index]");
    };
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
    if create_index && !dry_run {
        client.create_media_index(&config.index, config.dim).await?;
    }
    // A write to a missing index would create one with the wrong mapping.
    if !dry_run && !client.media_index_exists(&config.index).await? {
        bail!(
            "index {} does not exist; run with --create-index first",
            config.index
        );
    }
    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(2)
        .connect(&env("DATABASE_URL")?)
        .await?;

    let reader = BufReader::new(std::fs::File::open(file).with_context(|| format!("open {file}"))?);
    let summary = import_jsonl(
        reader,
        &model,
        &PgOwners(pool),
        &OpenSearchSink {
            client,
            index: config.index,
        },
        dry_run,
    )
    .await?;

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
