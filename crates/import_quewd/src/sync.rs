//! Reconcile: read everything, then in one transaction upsert one link row per
//! item and drop rows for items that vanished. Rows only; quewd.com is never written.

use crate::ids::{LOCAL, SOURCE, foreign_id, is_app_made, link_id};
use crate::reader::QuewdReader;
use crate::source::{QuewdSource, SourceError};
use async_trait::async_trait;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;
use uuid::Uuid;

/// The link table failed; sync stops without guessing.
#[derive(Debug, thiserror::Error)]
#[error("link store failed")]
pub struct StoreError;

/// Why a sync stopped. Every variant leaves the link table untouched.
#[derive(Debug, thiserror::Error)]
pub enum SyncError {
    #[error(transparent)]
    Source(#[from] SourceError),
    #[error(transparent)]
    Store(#[from] StoreError),
    #[error("refusing to drop {removing} of {existing} link rows in one run")]
    MassDelete { removing: usize, existing: usize },
}

/// One link row (maps to a `foreign_entity` row).
#[derive(Clone, Debug, PartialEq)]
pub struct LinkRow {
    pub id: Uuid,
    pub source: String,
    pub foreign_id: String,
    /// The `stored_for_id` the row is filed under.
    pub owner: String,
    pub metadata: Value,
}

/// Where link rows live.
#[async_trait]
pub trait LinkStore: Send + Sync {
    async fn existing(&self, owner: &str) -> Result<Vec<LinkRow>, StoreError>;
    /// Upsert `rows` and delete `remove` as ONE transaction: all or nothing.
    async fn apply(
        &self,
        owner: &str,
        rows: Vec<LinkRow>,
        remove: Vec<Uuid>,
    ) -> Result<(), StoreError>;
}

/// In-memory store, keyed by row id like the real primary key.
#[derive(Default)]
pub struct MemoryLinkStore(pub Mutex<BTreeMap<Uuid, LinkRow>>);

#[async_trait]
impl LinkStore for MemoryLinkStore {
    async fn existing(&self, owner: &str) -> Result<Vec<LinkRow>, StoreError> {
        Ok(self
            .0
            .lock()
            .unwrap()
            .values()
            .filter(|r| r.owner == owner)
            .cloned()
            .collect())
    }
    async fn apply(
        &self,
        _owner: &str,
        rows: Vec<LinkRow>,
        remove: Vec<Uuid>,
    ) -> Result<(), StoreError> {
        let mut m = self.0.lock().unwrap();
        for r in rows {
            m.insert(r.id, r);
        }
        for id in remove {
            m.remove(&id);
        }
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

/// A run may drop at most this share of existing rows (and always up to
/// [`MASS_DELETE_FLOOR`] rows) before it is treated as a bad listing.
const MASS_DELETE_PERCENT: usize = 25;
const MASS_DELETE_FLOOR: usize = 5;

fn row(owner: &str, kind: &str, id: &str, metadata: Value) -> LinkRow {
    LinkRow {
        id: link_id(owner, kind, id),
        source: SOURCE.into(),
        foreign_id: foreign_id(kind, id),
        owner: owner.to_owned(),
        metadata,
    }
}

/// Gives each Quewd brand its CRM company (the same record Quew's Client filter
/// and a company's Tasks tab use). Must be idempotent: the same brand always
/// answers the same company id, and replaying never makes a second company.
#[async_trait]
pub trait BrandCompanies: Send + Sync {
    /// The CRM company id for `brand`, creating it when missing. `None` when the
    /// person has no CRM team to file it in (links are still written).
    async fn ensure(&self, brand: &crate::models::Brand) -> Result<Option<Uuid>, StoreError>;
}

/// No CRM: brands are linked but not filed as companies.
pub struct NoCompanies;

#[async_trait]
impl BrandCompanies for NoCompanies {
    async fn ensure(&self, _: &crate::models::Brand) -> Result<Option<Uuid>, StoreError> {
        Ok(None)
    }
}

/// The CRM company id a brand maps to inside a team: `UUIDv5(team, "quewd:brand:<id>")`,
/// the convention Quewd's imports use, so a replay finds the same record.
pub fn company_id(team: &Uuid, brand_id: &str) -> Uuid {
    Uuid::new_v5(team, format!("{SOURCE}:brand:{brand_id}").as_bytes())
}

/// Files a quewd.com task as a Quew task. The same contract as [`BrandCompanies`]:
/// the id is [`task_id`], so a replay answers the same task and never makes a second.
#[async_trait]
pub trait QuewTasks: Send + Sync {
    /// The Quew task id for `task`, creating it when missing, filed under
    /// `company` (its brand's CRM company) when there is one. `None` when the
    /// person has no Quew team (the link row is still written).
    async fn ensure(
        &self,
        task: &crate::models::QuewdTask,
        company: Option<Uuid>,
    ) -> Result<Option<Uuid>, StoreError>;
}

/// No Quew team: tasks are linked but not created as Quew tasks.
pub struct NoTasks;

#[async_trait]
impl QuewTasks for NoTasks {
    async fn ensure(
        &self,
        _: &crate::models::QuewdTask,
        _: Option<Uuid>,
    ) -> Result<Option<Uuid>, StoreError> {
        Ok(None)
    }
}

/// The Quew task id a quewd.com task maps to inside a team: `UUIDv5(team, "quewd:task:<id>")`.
pub fn task_id(team: &Uuid, quewd_task_id: &str) -> Uuid {
    Uuid::new_v5(team, format!("{SOURCE}:task:{quewd_task_id}").as_bytes())
}

/// [`sync_once_with`] without CRM.
pub async fn sync_once<S: QuewdSource>(
    reader: &QuewdReader<S>,
    store: &dyn LinkStore,
    owner: &str,
) -> Result<SyncReport, SyncError> {
    sync_once_with(reader, store, owner, &NoCompanies).await
}

/// One full reconcile for `owner` (the `stored_for_id`). Any failed or
/// malformed read aborts before the store is touched.
pub async fn sync_once_with<S: QuewdSource>(
    reader: &QuewdReader<S>,
    store: &dyn LinkStore,
    owner: &str,
    companies: &dyn BrandCompanies,
) -> Result<SyncReport, SyncError> {
    sync_once_full(reader, store, owner, companies, &NoTasks).await
}

/// [`sync_once_with`] plus Quew tasks: each brand becomes a CRM company, each
/// task a Quew task filed under its brand's company.
pub async fn sync_once_full<S: QuewdSource>(
    reader: &QuewdReader<S>,
    store: &dyn LinkStore,
    owner: &str,
    companies: &dyn BrandCompanies,
    quew: &dyn QuewTasks,
) -> Result<SyncReport, SyncError> {
    let mut rows = Vec::new();
    let mut company_of: BTreeMap<String, Uuid> = BTreeMap::new();
    for b in reader.brands().await? {
        let company = companies.ensure(&b).await?;
        if let Some(c) = company {
            company_of.insert(b.id.clone(), c);
        }
        rows.push(row(
            owner,
            "brand",
            &b.id,
            json!({ "name": b.name, "slug": b.slug, "archived": b.archived, "companyId": company }),
        ));
    }
    for p in reader.projects().await? {
        rows.push(row(
            owner,
            "project",
            &p.id,
            json!({ "name": p.name, "brandId": p.brand_id }),
        ));
    }
    for f in reader.folders().await? {
        rows.push(row(
            owner,
            "folder",
            &f.id,
            json!({ "name": f.name, "path": f.path, "fileCount": f.file_count }),
        ));
    }
    for file in reader.files().await? {
        rows.push(row(
            owner,
            "file",
            &file.id,
            file_metadata(&file),
        ));
    }
    for t in reader.tasks().await? {
        let company = t.brand_id.as_ref().and_then(|b| company_of.get(b)).copied();
        let quew_task = quew.ensure(&t, company).await?;
        rows.push(row(
            owner,
            "task",
            &t.id,
            json!({
                "number": t.number, "title": t.title, "stage": t.stage, "projectId": t.project_id,
                "brandId": t.brand_id, "deadline": t.deadline, "updatedAt": t.updated_at,
                "companyId": company, "quewTaskId": quew_task
            }),
        ));
    }

    let before: BTreeMap<Uuid, LinkRow> = store
        .existing(owner)
        .await?
        .into_iter()
        .map(|r| (r.id, r))
        .collect();
    let mut report = SyncReport::default();
    let mut seen = BTreeSet::new();
    let mut write = Vec::new();
    for mut r in rows {
        if !seen.insert(r.id) {
            continue;
        }
        // The person's own edits (a rename, a move) outlive quewd.com's values.
        if let Some(local) = before.get(&r.id).and_then(|old| old.metadata.get(LOCAL))
            && let Some(object) = r.metadata.as_object_mut()
        {
            object.insert(LOCAL.into(), local.clone());
        }
        // What the cutover load recorded and the library listing never sends
        // (where the bytes are, the organization, the source's own creation
        // date) stays, so a refresh cannot lose it.
        if let Some(old) = before.get(&r.id)
            && let Some(object) = r.metadata.as_object_mut()
        {
            for key in KEPT_FROM_LOAD {
                if !object.contains_key(*key)
                    && let Some(value) = old.metadata.get(*key)
                {
                    object.insert((*key).into(), value.clone());
                }
            }
        }
        match before.get(&r.id) {
            None => report.created += 1,
            Some(old) if old.metadata != r.metadata => report.updated += 1,
            Some(_) => {
                report.unchanged += 1;
                continue;
            }
        }
        write.push(r);
    }
    // Folders made in the app are not on quewd.com: never dropped, and not
    // counted when judging whether a listing came back too short.
    let synced: Vec<&LinkRow> = before
        .values()
        .filter(|r| !is_app_made(&r.foreign_id))
        .collect();
    let remove: Vec<Uuid> = synced
        .iter()
        .map(|r| r.id)
        .filter(|id| !seen.contains(id))
        .collect();
    let limit = (synced.len() * MASS_DELETE_PERCENT / 100).max(MASS_DELETE_FLOOR);
    if remove.len() > limit {
        return Err(SyncError::MassDelete {
            removing: remove.len(),
            existing: synced.len(),
        });
    }
    report.removed = remove.len();
    store.apply(owner, write, remove).await?;
    Ok(report)
}

/// Keys only the manifest load writes: the sync keeps them when the listing has none.
const KEPT_FROM_LOAD: &[&str] = &["bucket", "key", "org", "createdAt"];

/// A file's link row as the sync writes it. The dates are quewd.com's own and
/// are left out when it did not send them (never guessed).
fn file_metadata(file: &crate::models::LibraryFile) -> Value {
    let mut metadata = json!({
        "name": file.name, "type": file.kind, "mime": file.mime,
        "size": file.size, "folderId": file.folder_id, "linked": true
    });
    if let Some(object) = metadata.as_object_mut() {
        if let Some(created) = &file.created_at {
            object.insert("createdAt".to_owned(), json!(created));
        }
        if let Some(updated) = &file.updated_at {
            object.insert("updatedAt".to_owned(), json!(updated));
        }
    }
    metadata
}
