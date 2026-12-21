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

    /// Link the person's row to its Assets copy; `None` when no such row of theirs.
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

    /// Link a row to its Assets copy.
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
