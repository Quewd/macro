//! Typed reads over a [`QuewdSource`].

use crate::models::*;
use crate::source::{QuewdSource, SourceError};
use serde_json::{json, Value};

/// Reads quewd.com. Wrap the source in `ReadOnlySource` before handing it in.
pub struct QuewdReader<S> {
    src: S,
}

fn items<'a>(v: &'a Value, key: &str) -> &'a [Value] {
    v.as_array().map(Vec::as_slice).or_else(|| v.get(key).and_then(Value::as_array).map(Vec::as_slice)).unwrap_or(&[])
}

impl<S: QuewdSource> QuewdReader<S> {
    pub fn new(src: S) -> Self {
        Self { src }
    }

    pub async fn brands(&self) -> Result<Vec<Brand>, SourceError> {
        let v = self.src.call("list_brands", json!({})).await?;
        Ok(items(&v, "brands").iter().filter_map(Brand::parse).collect())
    }

    pub async fn projects(&self, brand_id: &str) -> Result<Vec<Project>, SourceError> {
        let v = self.src.call("list_projects", json!({ "brandId": brand_id })).await?;
        Ok(items(&v, "projects").iter().filter_map(Project::parse).collect())
    }

    /// Every folder, depth first, from the top level down.
    pub async fn folders(&self) -> Result<Vec<Folder>, SourceError> {
        let mut out = Vec::new();
        let mut stack = vec![String::new()];
        while let Some(parent) = stack.pop() {
            let v = self.src.call("list_library_folders", json!({ "parent_path": parent })).await?;
            for f in items(&v, "folders").iter().filter_map(Folder::parse) {
                stack.push(f.path.clone());
                out.push(f);
            }
        }
        Ok(out)
    }

    pub async fn files_in(&self, folder: &Folder) -> Result<Vec<LibraryFile>, SourceError> {
        let v = self.src.call("list_library_files", json!({ "folderId": folder.id })).await?;
        Ok(items(&v, "files").iter().filter_map(LibraryFile::parse).collect())
    }

    pub async fn tasks(&self) -> Result<Vec<QuewdTask>, SourceError> {
        let v = self.src.call("list_tasks", json!({})).await?;
        Ok(items(&v, "tasks").iter().filter_map(QuewdTask::parse).collect())
    }

    /// Fresh signed URL, fetched when a file is opened. Never stored.
    pub async fn signed_url(&self, file_id: &str) -> Result<String, SourceError> {
        let v = self.src.call("get_library_file_url", json!({ "fileId": file_id })).await?;
        v["url"].as_str().or_else(|| v["signedUrl"].as_str()).map(str::to_owned).ok_or(SourceError::Other)
    }

    /// Comments are read live, never copied.
    pub async fn task_comments(&self, task_id: &str) -> Result<Value, SourceError> {
        self.src.call("list_task_comments", json!({ "taskId": task_id })).await
    }
}
