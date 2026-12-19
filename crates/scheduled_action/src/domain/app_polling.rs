//! Routines' `app` trigger, by polling: for each owner with a routine that
//! watches an app, list that app's recent items through the owner's own
//! connection and admit an `app` event for each item that is new
//! (`created`) or whose update time moved (`updated`). The first look at an
//! app only remembers what is there, so turning a routine on does not fire it
//! for every old item.

use std::collections::{HashMap, HashSet};
use std::future::Future;

use quewd_user_id::user_id::QuewdUserIdStr;
use quewd_uuid::Uuid;
use rootcause::Report;
use serde_json::Value;

use crate::domain::event_runs::{EventIngestion, EventIngestionResult};
use crate::domain::event_trigger::{AppEventReceived, EventPayload, IncomingEvent};

#[cfg(test)]
mod test;

/// Items read from one listing, at most.
pub const MAX_POLLED_ITEMS: usize = 100;
/// A payload larger than this, as JSON, is not carried.
const MAX_PAYLOAD_BYTES: usize = 16 * 1024;
/// How deep in a listing to look for its items.
const MAX_DEPTH: usize = 4;

const ID_KEYS: [&str; 3] = ["id", "uri", "url"];
const UPDATED_KEYS: [&str; 9] = [
    "updatedAt",
    "updated_at",
    "last_edited_time",
    "lastEditedTime",
    "dateLastActivity",
    "modified_at",
    "modifiedAt",
    "updated",
    "timestamp",
];
const TITLE_KEYS: [&str; 5] = ["title", "name", "summary", "identifier", "subject"];

/// One item of an app's listing.
#[derive(Debug, Clone, PartialEq)]
pub struct PolledItem {
    pub id: String,
    pub updated_at: Option<String>,
    pub title: Option<String>,
    pub raw: Value,
}

/// When each item last changed, by id, as the last look saw it.
pub type SeenItems = HashMap<String, Option<String>>;

/// The items in a tool's output: the first list of objects that carry an id,
/// at the top or nested under an object's fields. An id listed twice counts
/// once, as first listed.
pub fn polled_items(output: &Value) -> Vec<PolledItem> {
    let mut ids = HashSet::new();
    find_items(output, 0)
        .unwrap_or_default()
        .into_iter()
        .filter(|item| ids.insert(item.id.clone()))
        .collect()
}

fn find_items(value: &Value, depth: usize) -> Option<Vec<PolledItem>> {
    match value {
        Value::Array(entries) => {
            let items: Vec<PolledItem> = entries
                .iter()
                .filter_map(item)
                .take(MAX_POLLED_ITEMS)
                .collect();
            if !items.is_empty() {
                return Some(items);
            }
            (depth < MAX_DEPTH)
                .then(|| {
                    entries
                        .iter()
                        .find_map(|entry| find_items(entry, depth + 1))
                })
                .flatten()
        }
        Value::Object(fields) if depth < MAX_DEPTH => fields
            .values()
            .find_map(|field| find_items(field, depth + 1)),
        _ => None,
    }
}

fn text(value: &Value) -> Option<String> {
    match value {
        Value::String(text) if !text.is_empty() => Some(text.clone()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
}

fn first_text(fields: &serde_json::Map<String, Value>, keys: &[&str]) -> Option<String> {
    keys.iter().find_map(|key| fields.get(*key).and_then(text))
}

fn item(value: &Value) -> Option<PolledItem> {
    let fields = value.as_object()?;
    let id = first_text(fields, &ID_KEYS)?;
    Some(PolledItem {
        id,
        updated_at: first_text(fields, &UPDATED_KEYS),
        title: first_text(fields, &TITLE_KEYS),
        raw: value.clone(),
    })
}

/// What changed since the last look: new ids are `created`; known ids whose
/// update time moved are `updated`. Items without an update time only ever
/// count as created.
pub fn changes<'a>(
    seen: &SeenItems,
    items: &'a [PolledItem],
) -> Vec<(&'static str, &'a PolledItem)> {
    items
        .iter()
        .filter_map(|item| match seen.get(&item.id) {
            None => Some(("created", item)),
            Some(before) => (item.updated_at.is_some() && *before != item.updated_at)
                .then_some(("updated", item)),
        })
        .collect()
}

/// Where polling keeps who watches what, and what each look saw.
pub trait AppPollStore: Send + Sync + 'static {
    /// Every (owner, app) an enabled routine watches.
    fn watched(
        &self,
    ) -> impl Future<Output = Result<Vec<(QuewdUserIdStr<'static>, String)>, Report>> + Send;

    /// Take `owner`'s `app` for this round; `false` when another replica
    /// has it, so two never look at once and admit one change twice.
    fn claim(
        &self,
        owner: &QuewdUserIdStr<'static>,
        app: &str,
    ) -> impl Future<Output = Result<bool, Report>> + Send;

    /// What the last look saw, or `None` before the first.
    fn seen(
        &self,
        owner: &QuewdUserIdStr<'static>,
        app: &str,
    ) -> impl Future<Output = Result<Option<SeenItems>, Report>> + Send;

    /// The routine event id of `owner`'s `app` item `item_id` changing as
    /// `kind` to `version` (its update time, or `""`): made the first time
    /// it is asked for, the same one every time after, so admitting the
    /// change again after a failure adds no second run.
    fn event_id(
        &self,
        owner: &QuewdUserIdStr<'static>,
        app: &str,
        item_id: &str,
        kind: &str,
        version: &str,
    ) -> impl Future<Output = Result<Uuid, Report>> + Send;

    /// Forget event ids older than a month: their changes were recorded
    /// long since.
    fn purge(&self) -> impl Future<Output = Result<u64, Report>> + Send;

    /// Remember a look's items.
    fn record(
        &self,
        owner: &QuewdUserIdStr<'static>,
        app: &str,
        items: &[PolledItem],
    ) -> impl Future<Output = Result<(), Report>> + Send;
}

/// Lists an app's recent items through its owner's connection.
pub trait AppLister: Send + Sync + 'static {
    /// The listing tool's output; `None` when the owner has no working
    /// connection to the app, or it has no tool that lists.
    fn list(
        &self,
        owner: &QuewdUserIdStr<'static>,
        app: &str,
    ) -> impl Future<Output = Result<Option<Value>, Report>> + Send;
}

/// What one round did.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct PollRound {
    pub watched: usize,
    pub admitted: usize,
    pub failed: usize,
}

/// Polls every watched app once per [`AppPoller::round`].
pub struct AppPoller<S, L, I> {
    store: S,
    lister: L,
    ingestion: I,
}

impl<S: AppPollStore, L: AppLister, I: EventIngestion> AppPoller<S, L, I> {
    pub fn new(store: S, lister: L, ingestion: I) -> Self {
        Self {
            store,
            lister,
            ingestion,
        }
    }

    /// Where looks are kept.
    pub fn store(&self) -> &S {
        &self.store
    }

    /// Look at every watched app once. One app failing never stops the
    /// others; it is looked at again next round.
    pub async fn round(&self) -> Result<PollRound, Report> {
        if let Err(error) = self.store.purge().await {
            tracing::warn!(error = ?error, "forgetting old app event ids failed");
        }
        let watched = self.store.watched().await?;
        let mut round = PollRound {
            watched: watched.len(),
            ..PollRound::default()
        };
        for (owner, app) in &watched {
            match self.poll(owner, app).await {
                Ok(admitted) => round.admitted += admitted,
                Err(error) => {
                    round.failed += 1;
                    tracing::warn!(%app, error = ?error, "app poll failed; trying again next round");
                }
            }
        }
        Ok(round)
    }

    async fn poll(&self, owner: &QuewdUserIdStr<'static>, app: &str) -> Result<usize, Report> {
        if !self.store.claim(owner, app).await? {
            return Ok(0);
        }
        let Some(output) = self.lister.list(owner, app).await? else {
            return Ok(0);
        };
        let items = polled_items(&output);
        let Some(seen) = self.store.seen(owner, app).await? else {
            // The first look only remembers.
            self.store.record(owner, app, &items).await?;
            return Ok(0);
        };
        let mut admitted = 0;
        for (kind, item) in changes(&seen, &items) {
            let event_id = self
                .store
                .event_id(
                    owner,
                    app,
                    &item.id,
                    kind,
                    item.updated_at.as_deref().unwrap_or_default(),
                )
                .await?;
            let event = IncomingEvent {
                event_id,
                schema_version: 1,
                routine_id: None,
                payload: EventPayload::App(AppEventReceived {
                    owner: owner.clone(),
                    app: app.to_owned(),
                    kind: kind.to_owned(),
                    item_id: item.id.clone(),
                    title: item.title.clone(),
                    updated_at: item.updated_at.clone(),
                    payload: carried(&item.raw),
                }),
            };
            // A failure here leaves the look unrecorded, so the next round
            // sees the same change again, under the same event id.
            match self.ingestion.ingest(&event).await? {
                EventIngestionResult::Admitted { .. } => admitted += 1,
                EventIngestionResult::Rejected(reason) => {
                    tracing::warn!(%app, %reason, "app event rejected by admission");
                }
            }
        }
        self.store.record(owner, app, &items).await?;
        Ok(admitted)
    }
}

fn carried(raw: &Value) -> Option<Value> {
    serde_json::to_vec(raw)
        .is_ok_and(|bytes| bytes.len() <= MAX_PAYLOAD_BYTES)
        .then(|| raw.clone())
}
