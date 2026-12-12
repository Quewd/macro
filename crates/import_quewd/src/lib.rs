//! Read quewd.com through MCP and link its items into the app without copying them.

pub mod ids;
#[cfg(feature = "media")]
pub mod media;
#[cfg(feature = "mcp")]
pub mod mcp;
#[cfg(feature = "axum")]
pub mod inbound;
pub mod models;
#[cfg(feature = "pg")]
pub mod pg;
pub mod reader;
pub mod source;
pub mod sync;

pub use ids::link_id;
pub use models::{Brand, Folder, LibraryFile, Project, QuewdTask};
pub use reader::QuewdReader;
pub use source::{QuewdSource, ReadOnlySource, SourceError, WriteBack, WriteBackSetting, READ_TOOLS, WRITE_TOOLS};
pub use sync::{company_id, task_id, sync_once_full, NoTasks, QuewTasks, sync_once_with, BrandCompanies, NoCompanies, sync_once, LinkRow, LinkStore, MemoryLinkStore, StoreError, SyncError, SyncReport};
