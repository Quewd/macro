//! Studio History service: records generations and reads them back per person.

#[cfg(test)]
mod test;

use std::sync::Arc;
use std::time::Duration;

use image_generation::domain::{
    models::{ImageAspectRatio, NewGeneratedImage, PendingHistoryRecord, StoredGeneratedImage},
    ports::{GeneratedImageHistory, ImageGenerationService, RecordedImage},
};
use model_owner::CreationPrincipal;
use quewd_user_id::user_id::QuewdUserIdStr;
use tokio::sync::oneshot;
use tracing::Instrument as _;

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

/// How long a made image waits for its copy into Assets before its History
/// row is written without it. A copy that finishes later is still linked.
pub(crate) const ASSETS_COPY_LIMIT: Duration = Duration::from_secs(20);

/// Shapes a History row can record, as `aspect_label` writes them.
const ASPECT_LABELS: [&str; 5] = ["1:1", "4:3", "3:4", "16:9", "9:16"];

/// Longest prompt a retried record carries.
const MAX_RECORD_PROMPT_BYTES: usize = 20_000;

/// Longest stored-image URL a retried record carries.
const MAX_RECORD_URL_BYTES: usize = 2_048;

/// Largest side a retried record may claim.
const MAX_RECORD_PIXELS: u32 = 16_384;

/// A copy into Assets running on its own task, so a slow copy never holds
/// up the image and a late one is never lost.
struct AssetsCopy {
    document: oneshot::Receiver<Option<String>>,
    row_written: oneshot::Sender<bool>,
}

impl AssetsCopy {
    /// Start copying `image` for the row `id`.
    fn start<R: StudioRepo + Clone>(
        repo: &R,
        shelf: Arc<dyn AssetsShelf>,
        principal: &CreationPrincipal,
        id: uuid::Uuid,
        name: String,
        image: StoredGeneratedImage,
    ) -> Self {
        let (document_tx, document) = oneshot::channel();
        let (row_written, row_rx) = oneshot::channel::<bool>();
        let repo = repo.clone();
        let principal = principal.clone();
        // One bounded copy per image, not a loop: it ends when the copy does.
        tokio::spawn(
            async move {
                let Some(user_id) = principal.user().cloned() else {
                    return;
                };
                let filed =
                    save_to_assets(&repo, shelf.as_ref(), &principal, &user_id, &name, &image).await;
                let Err(Some(late)) = document_tx.send(filed) else {
                    return;
                };
                // The row was written without this copy: link it now, or
                // take it back when there is no row to link it to.
                let linked = match row_rx.await {
                    Ok(true) => repo
                        .set_document(&user_id, id, &late)
                        .await
                        .inspect_err(|error| {
                            tracing::error!(error = %error, "late studio copy not linked");
                        })
                        .ok()
                        .flatten()
                        .is_some(),
                    _ => false,
                };
                if !linked {
                    let _ = shelf.remove(&principal, &late).await.inspect_err(|error| {
                        tracing::error!(error = ?error, document_id = %late, "late studio copy not removed");
                    });
                }
            }
            .in_current_span(),
        );
        Self {
            document,
            row_written,
        }
    }

    /// The copy, if it is done within `limit`; otherwise `None` and the
    /// sender to tell the copy whether its row was written.
    async fn within(
        mut self,
        limit: Duration,
    ) -> (Option<String>, Option<oneshot::Sender<bool>>) {
        match tokio::time::timeout(limit, &mut self.document).await {
            Ok(Ok(document)) => (document, None),
            Ok(Err(_)) => (None, None),
            Err(_) => {
                self.document.close();
                match self.document.try_recv() {
                    Ok(document) => (document, None),
                    Err(_) => {
                        tracing::warn!("studio copy still running; history row written without it");
                        (None, Some(self.row_written))
                    }
                }
            }
        }
    }
}

/// A retried record must describe one stored image plainly.
fn validate_record(record: &PendingHistoryRecord) -> Result<(), StudioError> {
    let bad = |message: &str| Err(StudioError::BadRequest(message.into()));
    if record.prompt.trim().is_empty() || record.prompt.len() > MAX_RECORD_PROMPT_BYTES {
        return bad("prompt is empty or too long");
    }
    if record
        .aspect_ratio
        .as_deref()
        .is_some_and(|aspect| !ASPECT_LABELS.contains(&aspect))
    {
        return bad("unknown aspect ratio");
    }
    if [record.width, record.height]
        .into_iter()
        .flatten()
        .any(|side| side == 0 || side > MAX_RECORD_PIXELS)
    {
        return bad("image size out of range");
    }
    // The URL the image was answered with: the stored file's own address.
    let own_url = record.url.len() <= MAX_RECORD_URL_BYTES
        && (record.url.starts_with("https://") || record.url.starts_with("http://"))
        && record
            .url
            .ends_with(&format!("/file/{}", record.static_file_id));
    if !own_url {
        return bad("url is not the stored image's");
    }
    if let Some(document) = &record.document_id {
        validate_assets_id(document)?;
    }
    Ok(())
}

/// Write a History row, trying once more when the first write fails.
async fn insert_twice<R: StudioRepo>(
    repo: &R,
    user_id: &QuewdUserIdStr<'_>,
    generation: &NewStudioGeneration,
) -> Result<StudioGeneration, R::Err> {
    match repo.insert(user_id, generation).await {
        Ok(row) => Ok(row),
        Err(first) => {
            tracing::warn!(error = %first, "studio history insert failed; retrying once");
            repo.insert(user_id, generation).await
        }
    }
}

/// What a retry needs when a made image's row could not be written.
fn pending(generation: &NewStudioGeneration) -> Box<PendingHistoryRecord> {
    Box::new(PendingHistoryRecord {
        generation_id: generation.id,
        static_file_id: generation.static_file_id.unwrap_or_default(),
        url: generation.url.clone(),
        prompt: generation.prompt.clone(),
        aspect_ratio: generation.aspect_ratio.clone(),
        width: generation.width.and_then(|w| u32::try_from(w).ok()),
        height: generation.height.and_then(|h| u32::try_from(h).ok()),
        document_id: generation.document_id.clone(),
    })
}

/// Keep an image that is already made (and paid for) for the person
/// `principal` acts for: copy it into their Studio folder in Assets (for at
/// most [`ASSETS_COPY_LIMIT`]), then write their History row linked to that
/// copy. A slow or failed copy never holds up or loses the image: the row is
/// written unlinked and a late copy is linked when it lands. A row that
/// cannot be written comes back as [`StudioError::NotRecorded`] with what a
/// retry needs, the Assets copy included, so nothing is left behind. The one
/// way rows are written: Studio's Generate, the assistant's image tool and
/// the SDK's `images.generate` all come through here, once per image.
async fn record_image<R: StudioRepo + Clone>(
    repo: &R,
    shelf: Option<&Arc<dyn AssetsShelf>>,
    principal: &CreationPrincipal,
    prompt: String,
    aspect_ratio: Option<ImageAspectRatio>,
    image: &StoredGeneratedImage,
) -> Result<StudioGeneration, StudioError> {
    let user_id = principal.user().ok_or(StudioError::UserRequired)?;
    let id = uuid::Uuid::now_v7();
    tracing::Span::current().record("generation_id", tracing::field::display(id));
    let (document_id, late_copy) = match shelf {
        Some(shelf) => {
            let name = file_name(&prompt, id, &image.mime_type);
            AssetsCopy::start(repo, Arc::clone(shelf), principal, id, name, image.clone())
                .within(ASSETS_COPY_LIMIT)
                .await
        }
        None => (None, None),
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
    let written = insert_twice(repo, user_id, &generation).await;
    if let Some(late_copy) = late_copy {
        let _ = late_copy.send(written.is_ok());
    }
    written.map_err(|error| {
        tracing::error!(
            error = %error,
            static_file_id = ?generation.static_file_id,
            generation_id = %generation.id,
            document_id = ?generation.document_id,
            "paid studio image not recorded in history; answered for a retry"
        );
        StudioError::NotRecorded(pending(&generation))
    })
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
impl<R: StudioRepo + Clone> GeneratedImageHistory for StudioImageHistory<R> {
    #[tracing::instrument(err, skip_all, fields(generation_id = tracing::field::Empty))]
    async fn record(
        &self,
        principal: &CreationPrincipal,
        prompt: &str,
        aspect_ratio: Option<ImageAspectRatio>,
        image: &StoredGeneratedImage,
    ) -> anyhow::Result<RecordedImage> {
        match record_image(
            &self.repo,
            self.shelf.as_ref(),
            principal,
            prompt.to_string(),
            aspect_ratio,
            image,
        )
        .await
        {
            Ok(row) => Ok(RecordedImage {
                generation_id: row.id,
                document_id: row.document_id,
                not_in_history: None,
            }),
            Err(StudioError::NotRecorded(pending)) => Ok(RecordedImage {
                generation_id: pending.generation_id,
                document_id: pending.document_id.clone(),
                not_in_history: Some(*pending),
            }),
            Err(error) => Err(error.into()),
        }
    }
}

impl<R: StudioRepo + Clone, I: ImageGenerationService + 'static> StudioService
    for StudioServiceImpl<R, I>
{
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
            self.shelf.as_ref(),
            principal,
            prompt,
            aspect_ratio,
            &image,
        )
        .await
    }

    // The prompt is the person's words: only ids go in the span.
    #[tracing::instrument(err, skip_all, fields(generation_id = %record.generation_id))]
    async fn record(
        &self,
        principal: &CreationPrincipal,
        record: PendingHistoryRecord,
    ) -> Result<StudioGeneration, StudioError> {
        let user_id = principal.user().ok_or(StudioError::UserRequired)?;
        validate_record(&record)?;
        // Written already (an earlier retry, or the first write after all).
        if let Some(row) = self
            .repo
            .get(user_id, record.generation_id)
            .await
            .map_err(internal)?
        {
            return Ok(row);
        }
        let shelf = self
            .shelf
            .as_deref()
            .ok_or(StudioError::AssetsUnavailable)?;
        let stored = shelf
            .is_stored_image(record.static_file_id)
            .await
            .map_err(|error| {
                tracing::error!(error = ?error, "stored image not checked");
                StudioError::AssetsUnavailable
            })?;
        if !stored {
            return Err(StudioError::BadRequest("not a stored image".into()));
        }
        // Link only a copy this person owns: never someone else's document.
        let document_id = match &record.document_id {
            Some(document) if shelf.owns(principal, document).await => Some(document.clone()),
            Some(_) => {
                tracing::warn!("retried record names a document the person does not own; not linked");
                None
            }
            None => None,
        };
        let generation = NewStudioGeneration {
            id: record.generation_id,
            tool: IMAGE_TOOL.into(),
            model: NANO_BANANA_MODEL_ID.into(),
            media_type: StudioMediaType::Image,
            prompt: record.prompt.clone(),
            aspect_ratio: record.aspect_ratio.clone(),
            url: record.url.clone(),
            static_file_id: Some(record.static_file_id),
            width: record.width.and_then(pixels),
            height: record.height.and_then(pixels),
            document_id,
        };
        let row = match insert_twice(&self.repo, user_id, &generation).await {
            Ok(row) => row,
            // Two retries at once: the other wrote it. Someone else's id is
            // never theirs to read, so it stays not recorded.
            Err(error) => match self
                .repo
                .get(user_id, record.generation_id)
                .await
                .map_err(internal)?
            {
                Some(row) => row,
                None => {
                    tracing::error!(error = %error, "retried studio record not written");
                    return Err(StudioError::NotRecorded(pending(&generation)));
                }
            },
        };
        if row.document_id.is_some() {
            return Ok(row);
        }
        // No copy to link: file one now; a failed copy keeps the row unsaved.
        match self.save_to_assets(principal, row.id).await {
            Ok(saved) => Ok(saved),
            Err(StudioError::AssetsUnavailable) => Ok(row),
            Err(error) => Err(error),
        }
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
