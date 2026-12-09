//! Typed reads over a [`QuewdSource`]. Read-only by construction: the source is
//! wrapped in [`ReadOnlySource`] here and cannot be taken back out.
//!
//! Any answer that is not the expected shape is an error, never "no items":
//! an empty list that is really a failure would otherwise delete link rows.

use crate::models::*;
use crate::source::{QuewdSource, ReadOnlySource, SourceError};
use serde_json::{json, Value};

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

    /// Every folder, from the top level down.
    pub async fn folders(&self) -> Result<Vec<Folder>, SourceError> {
        let mut out = Vec::new();
        let mut stack = vec![String::new()];
        while let Some(parent) = stack.pop() {
            let v = self.src.call("list_library_folders", json!({ "parent_path": parent })).await?;
            for f in parse_list(&v, Some("folders"), Folder::parse)? {
                stack.push(f.path.clone());
                out.push(f);
            }
        }
        Ok(out)
    }

    pub async fn files_in(&self, folder: &Folder) -> Result<Vec<LibraryFile>, SourceError> {
        let v = self.src.call("list_library_files", json!({ "folderId": folder.id })).await?;
        parse_list(&v, Some("files"), LibraryFile::parse)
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
