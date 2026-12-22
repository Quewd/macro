//! Ports (trait contracts) for Studio History.

use std::future::Future;

use model_owner::CreationPrincipal;
use quewd_user_id::user_id::QuewdUserIdStr;

use crate::domain::models::{
    HistoryPage, HistoryQuery, NewStudioGeneration, StudioError, StudioGeneration,
    StudioImageRequest,
};

/// Outbound persistence port. Every call is scoped to one person.
pub trait StudioRepo: Send + Sync + 'static {
    /// The error type returned by repository operations.
    type Err: std::error::Error + Send + Sync + 'static;

    /// Record a generation for `user_id`.
    fn insert(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        generation: &NewStudioGeneration,
    ) -> impl Future<Output = Result<StudioGeneration, Self::Err>> + Send;

    /// One page of the person's rows, newest first, at most `limit + 1` rows
    /// so the caller can tell whether more exist.
    fn list(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        query: &HistoryQuery,
    ) -> impl Future<Output = Result<Vec<StudioGeneration>, Self::Err>> + Send;

    /// One of the person's rows; `None` when no such row of theirs.
    fn get(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
    ) -> impl Future<Output = Result<Option<StudioGeneration>, Self::Err>> + Send;

    /// Link the person's row to its Assets copy unless it is already linked
    /// (the first copy wins); `None` when no unlinked row of theirs.
    fn set_document(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
        document_id: &str,
    ) -> impl Future<Output = Result<Option<StudioGeneration>, Self::Err>> + Send;

    /// Remove the person's row; `false` when no such row of theirs.
    fn delete(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
    ) -> impl Future<Output = Result<bool, Self::Err>> + Send;

    /// The person's Studio folder in Assets, if one was saved.
    fn assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
    ) -> impl Future<Output = Result<Option<String>, Self::Err>> + Send;

    /// Save the person's Studio folder in Assets unless one is already saved;
    /// returns the folder kept, so two devices saving at once agree on one.
    fn set_assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        folder_id: &str,
    ) -> impl Future<Output = Result<String, Self::Err>> + Send;

    /// Forget the saved folder, only while it is still `folder_id` (a folder
    /// another device saved since stays).
    fn clear_assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        folder_id: &str,
    ) -> impl Future<Output = Result<(), Self::Err>> + Send;
}

/// Inbound service port, used by the HTTP router.
pub trait StudioService: Send + Sync + 'static {
    /// Make a picture with the image tool and record it in History.
    fn generate_image(
        &self,
        principal: &CreationPrincipal,
        request: StudioImageRequest,
    ) -> impl Future<Output = Result<StudioGeneration, StudioError>> + Send;

    /// One page of the person's History.
    fn history(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        query: HistoryQuery,
    ) -> impl Future<Output = Result<HistoryPage, StudioError>> + Send;

    /// Copy a row's image into the person's Studio folder in Assets, unless
    /// it is already there; returns the row as linked.
    fn save_to_assets(
        &self,
        principal: &CreationPrincipal,
        id: uuid::Uuid,
    ) -> impl Future<Output = Result<StudioGeneration, StudioError>> + Send;

    /// Write the History row of an image whose row could not be written when
    /// it was made, linking the Assets copy already filed (when the person
    /// owns it) or filing one now. Writing the same record twice keeps one
    /// row.
    fn record(
        &self,
        principal: &CreationPrincipal,
        record: image_generation::domain::models::PendingHistoryRecord,
    ) -> impl Future<Output = Result<StudioGeneration, StudioError>> + Send;

    /// Link a row to its Assets copy; a row already linked keeps its copy.
    fn set_document(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
        document_id: String,
    ) -> impl Future<Output = Result<StudioGeneration, StudioError>> + Send;

    /// Remove a row from History (its Assets copy stays).
    fn delete(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
    ) -> impl Future<Output = Result<(), StudioError>> + Send;

    /// The person's Studio folder in Assets, if saved.
    fn assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
    ) -> impl Future<Output = Result<Option<String>, StudioError>> + Send;

    /// Save the person's Studio folder in Assets unless one is already saved;
    /// returns the folder kept.
    fn set_assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        folder_id: String,
    ) -> impl Future<Output = Result<String, StudioError>> + Send;

    /// Forget the saved folder (it was deleted in Assets), only while it is
    /// still `folder_id`.
    fn clear_assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        folder_id: String,
    ) -> impl Future<Output = Result<(), StudioError>> + Send;
}

/// What filing an image into a folder came to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Filed {
    /// The image is now this Assets document.
    Document(String),
    /// The folder is gone (deleted or in the trash); nothing was filed.
    FolderGone,
}

/// The person's Assets, as Studio uses them: one "Studio" folder that every
/// made image is copied into.
// `async_trait` because the shelf is held as an object-safe `Arc<dyn AssetsShelf>`.
#[async_trait::async_trait]
pub trait AssetsShelf: Send + Sync + 'static {
    /// Make a new "Studio" folder owned by the person `principal` acts for;
    /// returns its id.
    async fn make_folder(&self, principal: &CreationPrincipal) -> anyhow::Result<String>;

    /// Copy `image` into `folder_id` as `file_name`.
    async fn file_image(
        &self,
        principal: &CreationPrincipal,
        folder_id: &str,
        file_name: &str,
        image: &image_generation::domain::models::StoredGeneratedImage,
    ) -> anyhow::Result<Filed>;

    /// Remove a copy this shelf just filed (another copy of the image won).
    async fn remove(&self, principal: &CreationPrincipal, document_id: &str) -> anyhow::Result<()>;

    /// Whether `static_file_id` is a stored image.
    async fn is_stored_image(&self, static_file_id: uuid::Uuid) -> anyhow::Result<bool>;

    /// Whether the person `principal` acts for owns `document_id`.
    async fn owns(&self, principal: &CreationPrincipal, document_id: &str) -> bool;

    /// The stored image's permanent address, built here from its id: the same
    /// address the static file service answers when the image is saved.
    fn stored_image_url(&self, static_file_id: uuid::Uuid) -> String;
}
