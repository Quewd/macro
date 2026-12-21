//! Studio History service: records generations and reads them back per person.

#[cfg(test)]
mod test;

use std::sync::Arc;

use image_generation::domain::{
    models::{ImageAspectRatio, NewGeneratedImage, StoredGeneratedImage},
    ports::{GeneratedImageHistory, ImageGenerationService},
};
use model_owner::CreationPrincipal;
use quewd_user_id::user_id::QuewdUserIdStr;

use crate::domain::models::{
    HistoryPage, HistoryQuery, IMAGE_TOOL, MAX_PAGE_SIZE, NANO_BANANA_MODEL_ID,
    NewStudioGeneration, StudioError, StudioGeneration, StudioImageRequest, StudioMediaType,
    aspect_label, validate_assets_id, validate_tool,
};
use crate::domain::ports::{StudioRepo, StudioService};

/// Concrete service over a repository and the (admitted) image use case.
pub struct StudioServiceImpl<R, I> {
    repo: R,
    images: Arc<I>,
}

impl<R, I> StudioServiceImpl<R, I> {
    /// Compose the repository and the image use case.
    pub fn new(repo: R, images: Arc<I>) -> Self {
        Self { repo, images }
    }
}

fn internal<E: std::error::Error + Send + Sync + 'static>(error: E) -> StudioError {
    StudioError::Internal(rootcause::Report::new(error).into_dynamic())
}

fn pixels(value: u32) -> Option<i32> {
    i32::try_from(value).ok()
}

/// Record an image that is already made (and paid for) in `user_id`'s
/// History. The one way rows are written: Studio's Generate and the
/// assistant's image tool both come through here.
async fn record_image<R: StudioRepo>(
    repo: &R,
    user_id: &QuewdUserIdStr<'_>,
    prompt: String,
    aspect_ratio: Option<ImageAspectRatio>,
    image: &StoredGeneratedImage,
) -> Result<StudioGeneration, StudioError> {
    let generation = NewStudioGeneration {
        id: uuid::Uuid::now_v7(),
        tool: IMAGE_TOOL.into(),
        model: NANO_BANANA_MODEL_ID.into(),
        media_type: StudioMediaType::Image,
        prompt,
        aspect_ratio: aspect_ratio.map(|a| aspect_label(a).to_string()),
        url: image.static_file.url.clone(),
        static_file_id: Some(image.static_file.id),
        width: pixels(image.width),
        height: pixels(image.height),
    };
    tracing::Span::current().record("generation_id", tracing::field::display(generation.id));
    // The image is already paid for: try the History row twice, and if it
    // still fails, log the stored file so it can be recovered by hand.
    match repo.insert(user_id, &generation).await {
        Ok(row) => Ok(row),
        Err(first) => {
            tracing::warn!(error = %first, "studio history insert failed; retrying once");
            repo.insert(user_id, &generation).await.map_err(|error| {
                tracing::error!(
                    static_file_id = ?generation.static_file_id,
                    generation_id = %generation.id,
                    "paid studio image not recorded in history"
                );
                internal(error)
            })
        }
    }
}

/// Studio History as the image tool's History, so a picture an assistant
/// makes for a person lands in their History exactly like one made in Studio.
pub struct StudioImageHistory<R> {
    repo: R,
}

impl<R> StudioImageHistory<R> {
    /// History over `repo`.
    pub fn new(repo: R) -> Self {
        Self { repo }
    }
}

#[async_trait::async_trait]
impl<R: StudioRepo> GeneratedImageHistory for StudioImageHistory<R> {
    #[tracing::instrument(err, skip_all, fields(generation_id = tracing::field::Empty))]
    async fn record(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        prompt: &str,
        aspect_ratio: Option<ImageAspectRatio>,
        image: &StoredGeneratedImage,
    ) -> anyhow::Result<uuid::Uuid> {
        let row =
            record_image(&self.repo, user_id, prompt.to_string(), aspect_ratio, image).await?;
        Ok(row.id)
    }
}

impl<R: StudioRepo, I: ImageGenerationService + 'static> StudioService for StudioServiceImpl<R, I> {
    // The prompt is the person's words: only sizes go in the span.
    #[tracing::instrument(err, skip_all, fields(
        reference_count = request.reference_images.len(),
        generation_id = tracing::field::Empty,
    ))]
    async fn generate_image(
        &self,
        principal: &CreationPrincipal,
        request: StudioImageRequest,
    ) -> Result<StudioGeneration, StudioError> {
        let user_id = principal.user().ok_or(StudioError::UserRequired)?.clone();
        let aspect_ratio = request.aspect_ratio;
        let prompt = request.prompt.clone();
        let image = self
            .images
            .create_generated_image(
                principal,
                NewGeneratedImage {
                    prompt: request.prompt,
                    aspect_ratio,
                    reference_images: request.reference_images,
                    agent_session_id: None,
                },
            )
            .await?;
        record_image(&self.repo, &user_id, prompt, aspect_ratio, &image).await
    }

    #[tracing::instrument(err, skip_all, fields(limit = query.limit))]
    async fn history(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        query: HistoryQuery,
    ) -> Result<HistoryPage, StudioError> {
        if let Some(tool) = &query.tool {
            validate_tool(tool)?;
        }
        let limit = query.limit.clamp(1, MAX_PAGE_SIZE);
        let query = HistoryQuery { limit, ..query };
        let mut generations = self.repo.list(user_id, &query).await.map_err(internal)?;
        let has_more = generations.len() > limit as usize;
        generations.truncate(limit as usize);
        Ok(HistoryPage {
            generations,
            has_more,
        })
    }

    #[tracing::instrument(err, skip_all, fields(%id))]
    async fn set_document(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
        document_id: String,
    ) -> Result<StudioGeneration, StudioError> {
        validate_assets_id(&document_id)?;
        self.repo
            .set_document(user_id, id, &document_id)
            .await
            .map_err(internal)?
            .ok_or(StudioError::NotFound)
    }

    #[tracing::instrument(err, skip_all, fields(%id))]
    async fn delete(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
    ) -> Result<(), StudioError> {
        if self.repo.delete(user_id, id).await.map_err(internal)? {
            Ok(())
        } else {
            Err(StudioError::NotFound)
        }
    }

    #[tracing::instrument(err, skip_all)]
    async fn assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
    ) -> Result<Option<String>, StudioError> {
        self.repo.assets_folder(user_id).await.map_err(internal)
    }

    #[tracing::instrument(err, skip_all)]
    async fn set_assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        folder_id: String,
    ) -> Result<String, StudioError> {
        validate_assets_id(&folder_id)?;
        self.repo
            .set_assets_folder(user_id, &folder_id)
            .await
            .map_err(internal)
    }

    #[tracing::instrument(err, skip_all)]
    async fn clear_assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        folder_id: String,
    ) -> Result<(), StudioError> {
        validate_assets_id(&folder_id)?;
        self.repo
            .clear_assets_folder(user_id, &folder_id)
            .await
            .map_err(internal)
    }
}
