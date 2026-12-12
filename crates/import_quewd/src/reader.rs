//! Typed reads over a [`QuewdSource`]. Read-only by construction: the source is
//! wrapped in [`ReadOnlySource`] here and cannot be taken back out.
//!
//! Any answer that is not the expected shape is an error, never "no items":
//! an empty list that is really a failure would otherwise delete link rows.

use crate::models::*;
use crate::source::{QuewdSource, ReadOnlySource, SourceError};
use serde_json::{json, Value};

/// Files per `list_library_files` call: quewd.com's own cap.
pub const FILE_PAGE: u64 = 200;

/// Reads quewd.com.
pub struct QuewdReader<S> {
    src: ReadOnlySource<S>,
}

/// The list in an answer: a bare array, or an object holding it under `key`.
/// Every element must parse; one that does not fails the whole read.
fn parse_list<T>(v: &Value, key: Option<&str>, parse: fn(&Value) -> Option<T>) -> Result<Vec<T>, SourceError> {
    let arr = match (v.as_array(), key.and_then(|k| v.get(k)).and_then(Value::as_array)) {
        (Some(a), _) => a,
        (None, Some(a)) => a,
        _ => return Err(SourceError::BadShape),
    };
    arr.iter().map(|e| parse(e).ok_or(SourceError::BadShape)).collect()
}

impl<S: QuewdSource> QuewdReader<S> {
    pub fn new(src: S) -> Self {
        Self { src: ReadOnlySource::new(src) }
    }

    /// Any tool by name, still through the read-only guard (a write tool is refused).
    pub async fn call_guarded(&self, tool: &str, args: Value) -> Result<Value, SourceError> {
        self.src.call(tool, args).await
    }

    pub async fn brands(&self) -> Result<Vec<Brand>, SourceError> {
        parse_list(&self.src.call("list_brands", json!({})).await?, None, Brand::parse)
    }

    /// All projects in one call (no per-brand round trips).
    pub async fn projects(&self) -> Result<Vec<Project>, SourceError> {
        parse_list(&self.src.call("list_projects", json!({})).await?, None, Project::parse)
    }

    /// Every folder, from the top level down, walked by folder id (two folders
    /// with the same name are still two folders). A folder seen twice, or a
    /// child listing that answers for the top level (a quewd.com that ignores
    /// `parent_id`), fails the read instead of looping or guessing.
    pub async fn folders(&self) -> Result<Vec<Folder>, SourceError> {
        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        let mut stack: Vec<Option<String>> = vec![None];
        while let Some(parent) = stack.pop() {
            let args = match &parent {
                None => json!({}),
                Some(id) => json!({ "parent_id": id }),
            };
            let v = self.src.call("list_library_folders", args).await?;
            if parent.is_some() && v.get("parentPath").map_or(true, Value::is_null) {
                return Err(SourceError::Incomplete);
            }
            for f in parse_list(&v, Some("folders"), Folder::parse)? {
                if !seen.insert(f.id.clone()) {
                    return Err(SourceError::Incomplete);
                }
                stack.push(Some(f.id.clone()));
                out.push(f);
            }
        }
        Ok(out)
    }

    /// Every file directly in `folder`, page by page (quewd.com answers at most
    /// [`FILE_PAGE`] per call). Ends only when quewd.com says there is no next
    /// page and the count read equals its `totalCount`; anything else is
    /// [`SourceError::Incomplete`], never a short list.
    pub async fn files_in(&self, folder: &Folder) -> Result<Vec<LibraryFile>, SourceError> {
        let mut out: Vec<LibraryFile> = Vec::new();
        let mut offset: u64 = 0;
        let mut total: u64;
        loop {
            let v = self
                .src
                .call("list_library_files", json!({ "parent_id": folder.id, "limit": FILE_PAGE, "offset": offset }))
                .await?;
            let page = parse_list(&v, Some("items"), LibraryFile::parse)?;
            total = v.get("totalCount").and_then(Value::as_u64).ok_or(SourceError::BadShape)?;
            let got = page.len() as u64;
            out.extend(page);
            match v.get("nextOffset") {
                Some(Value::Number(n)) => {
                    let next = n.as_u64().ok_or(SourceError::BadShape)?;
                    // Must move forward, or a bad answer would loop forever.
                    if got == 0 || next <= offset {
                        return Err(SourceError::Incomplete);
                    }
                    offset = next;
                }
                // Last page, or no paging in the answer at all (an older quewd.com).
                _ => break,
            }
        }
        if (out.len() as u64) < total {
            return Err(SourceError::Incomplete);
        }
        Ok(out)
    }

    pub async fn tasks(&self) -> Result<Vec<QuewdTask>, SourceError> {
        parse_list(&self.src.call("list_tasks", json!({})).await?, None, QuewdTask::parse)
    }

    /// Fresh signed URL, fetched when a file is opened. Never stored.
    pub async fn signed_url(&self, file_id: &str) -> Result<String, SourceError> {
        let v = self.src.call("get_library_file_url", json!({ "fileId": file_id })).await?;
        v["url"].as_str().map(str::to_owned).ok_or(SourceError::BadShape)
    }

    /// Comments are read live, never copied.
    pub async fn task_comments(&self, task_id: &str) -> Result<Value, SourceError> {
        self.src.call("list_task_comments", json!({ "taskId": task_id })).await
    }
}
