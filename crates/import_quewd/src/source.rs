//! The one way to reach quewd.com, with the read-only guard and the write-back gate.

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

/// The only tools write-back may ever call. Orders, generation, spending, deletes
/// and everything else are refused even when write-back is on.
pub const WRITE_TOOLS: &[&str] = &[
    "update_task",
    "update_task_status",
    "add_task_comment",
    "move_library_files",
    "begin_library_upload",
    "finish_library_upload",
];

/// Why a call failed. Never carries provider text.
#[derive(Debug, thiserror::Error)]
pub enum SourceError {
    #[error("tool `{0}` is not allowed here; refused")]
    NotAllowed(String),
    #[error("write-back is off")]
    WriteBackOff,
    #[error("quewd is not connected")]
    NotConnected,
    #[error("rate limited")]
    RateLimited,
    #[error("quewd answered with a shape this app does not read")]
    BadShape,
    #[error("quewd answered part of a listing and cannot page to the rest")]
    Incomplete,
    #[error("quewd call failed")]
    Other,
}

/// A way to call quewd.com tools (the app's MCP connection, or a test double).
#[async_trait]
pub trait QuewdSource: Send + Sync {
    async fn call(&self, tool: &str, args: Value) -> Result<Value, SourceError>;
}

/// Wraps a source so only [`READ_TOOLS`] ever get through. The reader builds
/// this itself; nothing else can hand it a raw source.
pub struct ReadOnlySource<S>(S);

impl<S> ReadOnlySource<S> {
    pub(crate) fn new(inner: S) -> Self {
        Self(inner)
    }
}

#[async_trait]
impl<S: QuewdSource> QuewdSource for ReadOnlySource<S> {
    async fn call(&self, tool: &str, args: Value) -> Result<Value, SourceError> {
        if !READ_TOOLS.contains(&tool) {
            return Err(SourceError::NotAllowed(tool.to_owned()));
        }
        self.0.call(tool, args).await
    }
}

/// The write-back setting. Off unless someone turns it on.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct WriteBackSetting {
    enabled: bool,
}

impl WriteBackSetting {
    pub fn off() -> Self {
        Self { enabled: false }
    }
    pub fn on() -> Self {
        Self { enabled: true }
    }
    pub fn is_on(&self) -> bool {
        self.enabled
    }
}

/// Write-through to quewd.com. Refuses while the setting is off, and refuses any
/// tool outside [`WRITE_TOOLS`] while on. Uploads may only add a new version.
pub struct WriteBack<S> {
    setting: WriteBackSetting,
    inner: S,
}

impl<S: QuewdSource> WriteBack<S> {
    pub fn new(inner: S, setting: WriteBackSetting) -> Self {
        Self { setting, inner }
    }

    pub async fn write(&self, tool: &str, args: Value) -> Result<Value, SourceError> {
        if !self.setting.is_on() {
            return Err(SourceError::WriteBackOff);
        }
        if !WRITE_TOOLS.contains(&tool) {
            return Err(SourceError::NotAllowed(tool.to_owned()));
        }
        if tool == "begin_library_upload"
            && args.get("new_version_of").and_then(Value::as_str).is_none()
        {
            return Err(SourceError::NotAllowed(
                "begin_library_upload without new_version_of".into(),
            ));
        }
        self.inner.call(tool, args).await
    }
}
