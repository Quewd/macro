//! Typed reads over a [`QuewdSource`]. Read-only by construction: the source is
//! wrapped in [`ReadOnlySource`] here and cannot be taken back out.
//!
//! Any answer that is not the expected shape is an error, never "no items":
//! an empty list that is really a failure would otherwise delete link rows.

use crate::models::*;
use crate::source::{QuewdSource, ReadOnlySource, SourceError};
use serde_json::{Value, json};
use std::collections::HashSet;
use std::time::Duration;

/// Files per `list_library_files` call: quewd.com's own cap.
pub const FILE_PAGE: u64 = 200;
/// Tries per call while quewd.com answers "rate limited" (it allows 120 calls a minute).
pub const RATE_LIMIT_TRIES: u32 = 20;

/// Reads quewd.com.
pub struct QuewdReader<S> {
    src: ReadOnlySource<S>,
    /// Pause before retrying a rate-limited call.
    wait: Duration,
}

/// The list in an answer: a bare array, or an object holding it under `key`.
/// Every element must parse; one that does not fails the whole read.
fn parse_list<T>(
    v: &Value,
    key: Option<&str>,
    parse: fn(&Value) -> Option<T>,
) -> Result<Vec<T>, SourceError> {
    let arr = match (
        v.as_array(),
        key.and_then(|k| v.get(k)).and_then(Value::as_array),
    ) {
        (Some(a), _) => a,
        (None, Some(a)) => a,
        _ => return Err(SourceError::BadShape),
    };
    arr.iter()
        .map(|e| parse(e).ok_or(SourceError::BadShape))
        .collect()
}

impl<S: QuewdSource> QuewdReader<S> {
    pub fn new(src: S) -> Self {
        Self {
            src: ReadOnlySource::new(src),
            wait: Duration::from_secs(15),
        }
    }

    /// The pause between rate-limited retries (tests use zero).
    pub fn with_retry_wait(mut self, wait: Duration) -> Self {
        self.wait = wait;
        self
    }

    /// One guarded call; a rate-limited answer waits and tries again, up to [`RATE_LIMIT_TRIES`].
    async fn call(&self, tool: &str, args: Value) -> Result<Value, SourceError> {
        let mut tries = 0;
        loop {
            match self.src.call(tool, args.clone()).await {
                Err(SourceError::RateLimited) if tries + 1 < RATE_LIMIT_TRIES => {
                    tries += 1;
                    tokio::time::sleep(self.wait).await;
                }
                other => return other,
            }
        }
    }

    /// Any tool by name, still through the read-only guard (a write tool is refused).
    pub async fn call_guarded(&self, tool: &str, args: Value) -> Result<Value, SourceError> {
        self.src.call(tool, args).await
    }

    pub async fn brands(&self) -> Result<Vec<Brand>, SourceError> {
        parse_list(
            &self.call("list_brands", json!({})).await?,
            None,
            Brand::parse,
        )
    }

    /// All projects in one call (no per-brand round trips).
    pub async fn projects(&self) -> Result<Vec<Project>, SourceError> {
        parse_list(
            &self.call("list_projects", json!({})).await?,
            None,
            Project::parse,
        )
    }

    /// Every folder at any depth, in one call (`recursive`). Folders are told
    /// apart by id, so same-named folders stay two folders. An answer without
    /// `parentId` on each folder is a quewd.com that does not walk the tree: it
    /// would hand back the top level only, so it fails instead.
    pub async fn folders(&self) -> Result<Vec<Folder>, SourceError> {
        let v = self
            .call("list_library_folders", json!({ "recursive": true }))
            .await?;
        let raw = v
            .get("folders")
            .and_then(Value::as_array)
            .ok_or(SourceError::BadShape)?;
        if raw.iter().any(|f| f.get("parentId").is_none()) {
            return Err(SourceError::Incomplete);
        }
        let folders = parse_list(&v, Some("folders"), Folder::parse)?;
        let mut seen = HashSet::new();
        if !folders.iter().all(|f| seen.insert(f.id.clone())) {
            return Err(SourceError::Incomplete);
        }
        Ok(folders)
    }

    /// Every Library file this person can see (any folder, or none), page by
    /// page in quewd.com's fixed name order. Whole only when every page carries
    /// `nextOffset`, `totalCount` never moves between pages, and the distinct
    /// files read equal it. Otherwise [`SourceError::Incomplete`], never a short list:
    /// a file added or removed mid-read shifts the pages, which these checks catch.
    pub async fn files(&self) -> Result<Vec<LibraryFile>, SourceError> {
        let mut out: Vec<LibraryFile> = Vec::new();
        let mut seen = HashSet::new();
        let mut offset: u64 = 0;
        let mut total: Option<u64> = None;
        loop {
            let v = self
                .call(
                    "list_library_files",
                    json!({ "limit": FILE_PAGE, "offset": offset }),
                )
                .await?;
            let page = parse_list(&v, Some("items"), LibraryFile::parse)?;
            let t = v
                .get("totalCount")
                .and_then(Value::as_u64)
                .ok_or(SourceError::BadShape)?;
            if total.is_some_and(|before| before != t) {
                return Err(SourceError::Incomplete);
            }
            total = Some(t);
            let got = page.len() as u64;
            for f in page {
                if seen.insert(f.id.clone()) {
                    out.push(f);
                }
            }
            match v.get("nextOffset") {
                Some(Value::Number(n)) => {
                    let next = n.as_u64().ok_or(SourceError::BadShape)?;
                    // Must move forward, or a bad answer would loop forever.
                    if got == 0 || next <= offset {
                        return Err(SourceError::Incomplete);
                    }
                    offset = next;
                }
                Some(Value::Null) => break,
                // No paging in the answer at all: a quewd.com that cuts at 200.
                _ => return Err(SourceError::Incomplete),
            }
        }
        if out.len() as u64 != total.unwrap_or(0) {
            return Err(SourceError::Incomplete);
        }
        Ok(out)
    }

    pub async fn tasks(&self) -> Result<Vec<QuewdTask>, SourceError> {
        parse_list(
            &self.call("list_tasks", json!({})).await?,
            None,
            QuewdTask::parse,
        )
    }

    /// Fresh signed URL, fetched when a file is opened. Never stored.
    pub async fn signed_url(&self, file_id: &str) -> Result<String, SourceError> {
        let v = self
            .call("get_library_file_url", json!({ "fileId": file_id }))
            .await?;
        v["url"]
            .as_str()
            .map(str::to_owned)
            .ok_or(SourceError::BadShape)
    }

    /// Comments are read live, never copied.
    pub async fn task_comments(&self, task_id: &str) -> Result<Value, SourceError> {
        self.call("list_task_comments", json!({ "taskId": task_id }))
            .await
    }
}
