//! Read quewd.com through MCP and link its items into the app without copying them.

#[cfg(feature = "axum")]
pub mod drive;
pub mod ids;
#[cfg(feature = "axum")]
pub mod inbound;
#[cfg(feature = "mcp")]
pub mod mcp;
#[cfg(feature = "media")]
pub mod media;
pub mod models;
#[cfg(feature = "pg")]
pub mod pg;
#[cfg(feature = "axum")]
pub mod portal;
pub mod reader;
#[cfg(feature = "axum")]
pub mod review;
#[cfg(feature = "axum")]
pub mod shelf;
pub mod source;
pub mod sync;
#[cfg(feature = "toolset")]
pub mod toolset;

pub use ids::link_id;
pub use models::{Brand, Folder, LibraryFile, Project, QuewdTask};
pub use reader::QuewdReader;
pub use source::{
    QuewdSource, READ_TOOLS, ReadOnlySource, SourceError, WRITE_TOOLS, WriteBack, WriteBackSetting,
};
pub use sync::{
    BrandCompanies, LinkRow, LinkStore, MemoryLinkStore, NoCompanies, NoTasks, QuewTasks,
    StoreError, SyncError, SyncReport, company_id, sync_once, sync_once_full, sync_once_with,
    task_id,
};
