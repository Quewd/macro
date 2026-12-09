//! Reconcile: read everything, upsert one link row per item, drop rows for
//! items that vanished. Rows only; quewd.com is never written.

use crate::ids::{foreign_id, link_id, SOURCE};
use crate::reader::QuewdReader;
use crate::source::{QuewdSource, SourceError};

/// The link table failed; sync stops without guessing.
#[derive(Debug, thiserror::Error)]
#[error("link store failed")]
pub struct StoreError;

/// Why a sync stopped.
#[derive(Debug, thiserror::Error)]
pub enum SyncError {
    #[error(transparent)]
    Source(#[from] SourceError),
    #[error(transparent)]
    Store(#[from] StoreError),
}
use async_trait::async_trait;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;
use uuid::Uuid;

/// One link row (maps to a `foreign_entity` row).
#[derive(Clone, Debug, PartialEq)]
pub struct LinkRow {
    pub id: Uuid,
    pub source: String,
    pub foreign_id: String,
    pub owner: Uuid,
    pub metadata: Value,
}

/// Where link rows live. The Postgres adapter upserts on `id` (the primary key).
#[async_trait]
pub trait LinkStore: Send + Sync {
    async fn existing(&self, owner: &Uuid) -> Result<Vec<LinkRow>, StoreError>;
    async fn upsert(&self, row: LinkRow) -> Result<(), StoreError>;
    async fn remove(&self, id: &Uuid) -> Result<(), StoreError>;
}

/// In-memory store, keyed by row id like the real primary key.
#[derive(Default)]
pub struct MemoryLinkStore(pub Mutex<BTreeMap<Uuid, LinkRow>>);

#[async_trait]
impl LinkStore for MemoryLinkStore {
    async fn existing(&self, owner: &Uuid) -> Result<Vec<LinkRow>, StoreError> {
        Ok(self.0.lock().unwrap().values().filter(|r| &r.owner == owner).cloned().collect())
    }
    async fn upsert(&self, row: LinkRow) -> Result<(), StoreError> {
        self.0.lock().unwrap().insert(row.id, row);
        Ok(())
    }
    async fn remove(&self, id: &Uuid) -> Result<(), StoreError> {
        self.0.lock().unwrap().remove(id);
        Ok(())
    }
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct SyncReport {
    pub created: usize,
    pub updated: usize,
    pub unchanged: usize,
    pub removed: usize,
}

fn row(owner: &Uuid, kind: &str, id: &str, metadata: Value) -> LinkRow {
    LinkRow {
        id: link_id(owner, kind, id),
        source: SOURCE.into(),
        foreign_id: foreign_id(kind, id),
        owner: *owner,
        metadata,
    }
}

/// One full reconcile for `owner`. A failed read aborts before any row is
/// touched, so an outage never deletes links.
pub async fn sync_once<S: QuewdSource>(
    reader: &QuewdReader<S>,
    store: &dyn LinkStore,
    owner: &Uuid,
) -> Result<SyncReport, SyncError> {
    let mut rows = Vec::new();
    for b in reader.brands().await? {
        rows.push(row(owner, "brand", &b.id, json!({ "name": b.name, "slug": b.slug, "archived": b.archived })));
        for p in reader.projects(&b.id).await? {
            rows.push(row(owner, "project", &p.id, json!({ "name": p.name, "brandId": p.brand_id })));
        }
    }
    for f in reader.folders().await? {
        rows.push(row(owner, "folder", &f.id, json!({ "name": f.name, "path": f.path, "fileCount": f.file_count })));
        if f.file_count > 0 {
            for file in reader.files_in(&f).await? {
                rows.push(row(owner, "file", &file.id, json!({
                    "name": file.name, "type": file.kind, "mime": file.mime,
                    "size": file.size, "folderId": file.folder_id, "linked": true
                })));
            }
        }
    }
    for t in reader.tasks().await? {
        rows.push(row(owner, "task", &t.id, json!({
            "number": t.number, "title": t.title, "stage": t.stage, "projectId": t.project_id,
            "brandId": t.brand_id, "deadline": t.deadline, "updatedAt": t.updated_at
        })));
    }

    let before: BTreeMap<Uuid, LinkRow> = store.existing(owner).await?.into_iter().map(|r| (r.id, r)).collect();
    let mut report = SyncReport::default();
    let mut seen = BTreeSet::new();
    for r in rows {
        if !seen.insert(r.id) {
            continue;
        }
        match before.get(&r.id) {
            None => report.created += 1,
            Some(old) if old.metadata != r.metadata => report.updated += 1,
            Some(_) => {
                report.unchanged += 1;
                continue;
            }
        }
        store.upsert(r).await?;
    }
    for id in before.keys().filter(|id| !seen.contains(id)) {
        store.remove(id).await?;
        report.removed += 1;
    }
    Ok(report)
}
