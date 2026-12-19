//! The person's imported Assets library as iQ tools: list a folder, read a file.
//! Scoped to the signed-in user's own link rows; no connector is needed.

pub type ToolLibraryToolContext = import_quewd::toolset::LibraryToolContext;

/// The library tools over the shared database, signing stored copies with the
/// host's R2 settings (`MediaSigner::from_env`) when they are set.
pub fn build_library_tool_context(pool: sqlx::PgPool) -> ToolLibraryToolContext {
    ToolLibraryToolContext::new(pool, import_quewd::media::MediaSigner::from_env())
}
