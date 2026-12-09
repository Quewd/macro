//! The one way to reach quewd.com, with the read-only guard.

use async_trait::async_trait;
use serde_json::Value;

/// Tools the reader may call. Everything else is refused.
pub const READ_TOOLS: &[&str] = &[
    "list_brands",
    "list_projects",
    "list_library_folders",
    "list_library_files",
    "get_library_file_url",
    "list_tasks",
    "get_task",
    "list_task_comments",
    "list_file_comments",
];

/// Why a call failed. Never carries provider text.
#[derive(Debug, thiserror::Error)]
pub enum SourceError {
    #[error("tool `{0}` is not a read tool; refused")]
    NotReadOnly(String),
    #[error("write-back is off")]
    WriteBackOff,
    #[error("quewd is not connected")]
    NotConnected,
    #[error("rate limited")]
    RateLimited,
    #[error("quewd call failed")]
    Other,
}

/// A way to call quewd.com tools (the app's MCP connection, or a test double).
#[async_trait]
pub trait QuewdSource: Send + Sync {
    async fn call(&self, tool: &str, args: Value) -> Result<Value, SourceError>;
}

/// Wraps a source so only [`READ_TOOLS`] ever get through.
pub struct ReadOnlySource<S>(pub S);

#[async_trait]
impl<S: QuewdSource> QuewdSource for ReadOnlySource<S> {
    async fn call(&self, tool: &str, args: Value) -> Result<Value, SourceError> {
        if !READ_TOOLS.contains(&tool) {
            return Err(SourceError::NotReadOnly(tool.to_owned()));
        }
        self.0.call(tool, args).await
    }
}

/// Write-through to quewd.com (update_task, add_task_comment, moves, uploads).
/// A setting; OFF by default. While off every write is refused before any call.
pub struct WriteBack<S> {
    pub enabled: bool,
    inner: S,
}

impl<S: QuewdSource> WriteBack<S> {
    pub fn new(inner: S) -> Self {
        Self { enabled: false, inner }
    }

    pub async fn write(&self, tool: &str, args: Value) -> Result<Value, SourceError> {
        if !self.enabled {
            return Err(SourceError::WriteBackOff);
        }
        self.inner.call(tool, args).await
    }
}
