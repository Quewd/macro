//! Studio History service: records generations and reads them back per person.

#[cfg(test)]
mod test;

use std::sync::Arc;

use image_generation::domain::{
    models::{ImageAspectRatio, NewGeneratedImage, StoredGeneratedImage},
    ports::{GeneratedImageHistory, ImageGenerationService, RecordedImage},
};
use model_owner::CreationPrincipal;
use quewd_user_id::user_id::QuewdUserIdStr;

use crate::domain::models::{
    HistoryPage, HistoryQuery, IMAGE_TOOL, MAX_PAGE_SIZE, NANO_BANANA_MODEL_ID,
    NewStudioGeneration, StudioError, StudioGeneration, StudioImageRequest, StudioMediaType,
    aspect_label, validate_assets_id, validate_tool,
};
use crate::domain::ports::{AssetsShelf, Filed, StudioRepo, StudioService};

/// Concrete service over a repository and the (admitted) image use case.
pub struct StudioServiceImpl<R, I> {
    repo: R,
    images: Arc<I>,
    shelf: Option<Arc<dyn AssetsShelf>>,
}

impl<R, I> StudioServiceImpl<R, I> {
    /// Compose the repository and the image use case.
    pub fn new(repo: R, images: Arc<I>) -> Self {
        Self {
            repo,
            images,
            shelf: None,
        }
    }

    /// Copy every image made into the person's Studio folder in Assets.
    #[must_use]
    pub fn with_shelf(mut self, shelf: Arc<dyn AssetsShelf>) -> Self {
        self.shelf = Some(shelf);
        self
    }
}

fn internal<E: std::error::Error + Send + Sync + 'static>(error: E) -> StudioError {
    StudioError::Internal(rootcause::Report::new(error).into_dynamic())
}

fn pixels(value: u32) -> Option<i32> {
    i32::try_from(value).ok()
}

/// The made image behind a History row, as the shelf files it.
fn stored_image(row: &StudioGeneration) -> Result<StoredGeneratedImage, StudioError> {
    let id = row
        .static_file_id
        .ok_or_else(|| StudioError::BadRequest("this item has no stored file".into()))?;
    let extension = row.url.rsplit('.').next().unwrap_or_default();
    let mime_type = match extension.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => "image/png",
    };
    Ok(StoredGeneratedImage {
        markdown: String::new(),
        static_file: image_generation::domain::models::StoredImage {
            id,
            url: row.url.clone(),
        },
        mime_type: mime_type.to_string(),
        size_bytes: 0,
        width: row
            .width
            .and_then(|w| u32::try_from(w).ok())
            .unwrap_or_default(),
        height: row
            .height
            .and_then(|h| u32::try_from(h).ok())
            .unwrap_or_default(),
        note: None,
    })
}

/// The file name an image is saved under in Assets: the prompt's first six
/// words and the end of the row's id, as Studio's own save names it.
fn file_name(prompt: &str, id: uuid::Uuid, mime_type: &str) -> String {
    let words = prompt
        .to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .take(6)
        .collect::<Vec<_>>()
        .join("-");
    let words = if words.is_empty() {
        "studio".to_string()
    } else {
        words
    };
    let id = id.simple().to_string();
    let extension = match mime_type {
        "image/jpeg" => "jpg",
        "image/webp" => "webp",
        _ => "png",
    };
    format!("{words}-{}.{extension}", &id[id.len() - 6..])
}

/// The person's Studio folder: the saved one, or a new one saved now. When
/// two writers make one at once, the first saved is kept and used by both.
async fn studio_folder<R: StudioRepo>(
    repo: &R,
    shelf: &dyn AssetsShelf,
    principal: &CreationPrincipal,
    user_id: &QuewdUserIdStr<'_>,
) -> anyhow::Result<String> {
    if let Some(folder) = repo.assets_folder(user_id).await? {
        return Ok(folder);
    }
    let made = shelf.make_folder(principal).await?;
    Ok(repo.set_assets_folder(user_id, &made).await?)
}

/// Copy `image` into the person's Studio folder in Assets, making the folder
/// when there is none and making a new one once when the saved one is gone.
/// `None` when it could not be copied: the image is still kept in History.
async fn save_to_assets<R: StudioRepo>(
    repo: &R,
    shelf: &dyn AssetsShelf,
    principal: &CreationPrincipal,
    user_id: &QuewdUserIdStr<'_>,
    name: &str,
    image: &StoredGeneratedImage,
) -> Option<String> {
    let filed = async {
        let folder = studio_folder(repo, shelf, principal, user_id).await?;
        match shelf.file_image(principal, &folder, name, image).await? {
            Filed::Document(document) => Ok(Some(document)),
            Filed::FolderGone => {
                repo.clear_assets_folder(user_id, &folder).await?;
                let fresh = studio_folder(repo, shelf, principal, user_id).await?;
                match shelf.file_image(principal, &fresh, name, image).await? {
                    Filed::Document(document) => Ok(Some(document)),
                    Filed::FolderGone => Ok(None),
                }
            }
        }
    }
    .await;
    match filed {
        Ok(Some(document)) => Some(document),
        Ok(None) => {
            tracing::error!("studio folder gone twice; image kept in history only");
            None
        }
        Err(error) => {
            let error: anyhow::Error = error;
            tracing::error!(error = ?error, "studio image not copied to assets; kept in history");
            None
        }
    }
}

/// Keep an image that is already made (and paid for) for the person
/// `principal` acts for: copy it into their Studio folder in Assets, then
/// write their History row already linked to that copy, so no device ever
/// has to copy it and no two copies can race. The one way rows are written:
/// Studio's Generate and the assistant's image tool both come through here.
async fn record_image<R: StudioRepo>(
    repo: &R,
    shelf: Option<&dyn AssetsShelf>,
    principal: &CreationPrincipal,
    prompt: String,
    aspect_ratio: Option<ImageAspectRatio>,
    image: &StoredGeneratedImage,
) -> Result<StudioGeneration, StudioError> {
    let user_id = principal.user().ok_or(StudioError::UserRequired)?;
    let id = uuid::Uuid::now_v7();
    tracing::Span::current().record("generation_id", tracing::field::display(id));
    let document_id = match shelf {
        Some(shelf) => {
            let name = file_name(&prompt, id, &image.mime_type);
            save_to_assets(repo, shelf, principal, user_id, &name, image).await
        }
        None => None,
    };
    let generation = NewStudioGeneration {
        id,
        tool: IMAGE_TOOL.into(),
        model: NANO_BANANA_MODEL_ID.into(),
        media_type: StudioMediaType::Image,
        prompt,
        aspect_ratio: aspect_ratio.map(|a| aspect_label(a).to_string()),
        url: image.static_file.url.clone(),
        static_file_id: Some(image.static_file.id),
        width: pixels(image.width),
        height: pixels(image.height),
        document_id,
    };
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
                    document_id = ?generation.document_id,
                    "paid studio image not recorded in history"
                );
                internal(error)
            })
        }
    }
}

/// Studio History as the image tool's History, so a picture an assistant
/// makes for a person lands in their History and their Studio folder in
/// Assets exactly like one made in Studio.
pub struct StudioImageHistory<R> {
    repo: R,
    shelf: Option<Arc<dyn AssetsShelf>>,
}

impl<R> StudioImageHistory<R> {
    /// History over `repo`.
    pub fn new(repo: R) -> Self {
        Self { repo, shelf: None }
    }

    /// Also copy every image into the person's Studio folder in Assets.
    #[must_use]
    pub fn with_shelf(mut self, shelf: Arc<dyn AssetsShelf>) -> Self {
        self.shelf = Some(shelf);
        self
    }
}

#[async_trait::async_trait]
impl<R: StudioRepo> GeneratedImageHistory for StudioImageHistory<R> {
    #[tracing::instrument(err, skip_all, fields(generation_id = tracing::field::Empty))]
    async fn record(
        &self,
        principal: &CreationPrincipal,
        prompt: &str,
        aspect_ratio: Option<ImageAspectRatio>,
        image: &StoredGeneratedImage,
    ) -> anyhow::Result<RecordedImage> {
        let row = record_image(
            &self.repo,
            self.shelf.as_deref(),
            principal,
            prompt.to_string(),
            aspect_ratio,
            image,
        )
        .await?;
        Ok(RecordedImage {
            generation_id: row.id,
            document_id: row.document_id,
        })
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
        principal.user().ok_or(StudioError::UserRequired)?;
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
        record_image(
            &self.repo,
            self.shelf.as_deref(),
            principal,
            prompt,
            aspect_ratio,
            &image,
        )
        .await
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
    async fn save_to_assets(
        &self,
        principal: &CreationPrincipal,
        id: uuid::Uuid,
    ) -> Result<StudioGeneration, StudioError> {
        let user_id = principal.user().ok_or(StudioError::UserRequired)?;
        let row = self
            .repo
            .get(user_id, id)
            .await
            .map_err(internal)?
            .ok_or(StudioError::NotFound)?;
        if row.document_id.is_some() {
            return Ok(row);
        }
        let shelf = self
            .shelf
            .as_deref()
            .ok_or(StudioError::AssetsUnavailable)?;
        let image = stored_image(&row)?;
        let name = file_name(&row.prompt, row.id, &image.mime_type);
        let document = save_to_assets(&self.repo, shelf, principal, user_id, &name, &image)
            .await
            .ok_or(StudioError::AssetsUnavailable)?;
        if let Some(linked) = self
            .repo
            .set_document(user_id, id, &document)
            .await
            .map_err(internal)?
        {
            return Ok(linked);
        }
        // Another copy was linked first: take back only the one just made.
        let _ = shelf.remove(principal, &document).await.inspect_err(
            |error| tracing::error!(error = ?error, "duplicate studio copy not removed"),
        );
        self.repo
            .get(user_id, id)
            .await
            .map_err(internal)?
            .ok_or(StudioError::NotFound)
    }

    #[tracing::instrument(err, skip_all, fields(%id))]
    async fn set_document(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
        document_id: String,
    ) -> Result<StudioGeneration, StudioError> {
        validate_assets_id(&document_id)?;
        if let Some(linked) = self
            .repo
            .set_document(user_id, id, &document_id)
            .await
            .map_err(internal)?
        {
            return Ok(linked);
        }
        // Already linked: the first copy stays, and the caller sees it.
        self.repo
            .get(user_id, id)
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
