//! Inbound image-generation service and outbound provider/storage capabilities.
use super::models::{
    GenerateImageError, GeneratedImage, ImageAspectRatio, ImageGenerationError,
    ImageGenerationRequest, ImageReference, NewGeneratedImage, NewStaticImage, ReadImageError,
    ReferenceImage, SaveImageError, StoredGeneratedImage, StoredImage,
};
use ai_usage::{UsageContext, UsageRecorder};
use model_owner::CreationPrincipal;
use std::future::Future;

/// Renders an image from a text prompt and optional reference photos.
#[async_trait::async_trait]
pub trait ImageGenerator: Send + Sync + 'static {
    /// Generate one image for `request`, recording provider-reported usage even
    /// when the response cannot be turned into an image.
    async fn generate_image(
        &self,
        request: &ImageGenerationRequest,
        usage: &UsageContext,
        recorder: &dyn UsageRecorder,
    ) -> Result<GeneratedImage, ImageGenerationError>;
}

/// The generator for hosts with no image provider configured: every call
/// fails with [`ImageGenerationError::Unavailable`].
#[derive(Debug, Clone, Copy, Default)]
pub struct UnconfiguredImageGenerator;

#[async_trait::async_trait]
impl ImageGenerator for UnconfiguredImageGenerator {
    async fn generate_image(
        &self,
        _request: &ImageGenerationRequest,
        _usage: &UsageContext,
        _recorder: &dyn UsageRecorder,
    ) -> Result<GeneratedImage, ImageGenerationError> {
        Err(ImageGenerationError::Unavailable)
    }
}

/// Loads reference photos through their owning domains' inbound services.
pub trait ImageReferenceReader: Send + Sync {
    /// Resolve one image, checking document access for the creating principal.
    fn read_image(
        &self,
        principal: &CreationPrincipal,
        reference: &ImageReference,
    ) -> impl Future<Output = Result<ReferenceImage, ReadImageError>> + Send;
}

/// Reference reader for hosts that only support text-to-image generation.
#[derive(Debug, Clone, Copy, Default)]
pub struct UnconfiguredImageReferenceReader;

impl ImageReferenceReader for UnconfiguredImageReferenceReader {
    async fn read_image(
        &self,
        _principal: &CreationPrincipal,
        _reference: &ImageReference,
    ) -> Result<ReferenceImage, ReadImageError> {
        Err(ReadImageError::Unavailable)
    }
}

/// Saves generated image bytes to static file service.
pub trait ImageStore: Send + Sync {
    /// Upload image bytes and return their permanent location.
    fn save_image(
        &self,
        image: NewStaticImage,
    ) -> impl Future<Output = Result<StoredImage, SaveImageError>> + Send;
}

/// Inbound port for generating an image and saving it as a static file.
pub trait ImageGenerationService: Send + Sync {
    /// Generate and persist an image for the creating principal.
    fn create_generated_image(
        &self,
        principal: &CreationPrincipal,
        image: NewGeneratedImage,
    ) -> impl Future<Output = Result<StoredGeneratedImage, GenerateImageError>> + Send;
}

/// Composes saved images using the editor's serialization contract.
#[async_trait::async_trait]
pub trait ImageMarkdownComposer: Send + Sync {
    /// Return channel markup that preserves the intrinsic image dimensions.
    async fn compose_image(
        &self,
        image: &StoredImage,
        width: u32,
        height: u32,
    ) -> Result<String, super::models::ComposeImageError>;
}

/// Keeps each person's generated images in their Studio History and their
/// Studio folder in Assets, so a picture made by an assistant lands where
/// pictures made in Studio do.
// `async_trait` because history is held as an object-safe `Arc<dyn GeneratedImageHistory>`.
#[async_trait::async_trait]
pub trait GeneratedImageHistory: Send + Sync + 'static {
    /// Record `image`, made from `prompt`, for the user `principal` acts for,
    /// and only in that person's History.
    async fn record(
        &self,
        principal: &model_owner::CreationPrincipal,
        prompt: &str,
        aspect_ratio: Option<ImageAspectRatio>,
        image: &StoredGeneratedImage,
    ) -> anyhow::Result<RecordedImage>;
}

/// Where a recorded image landed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedImage {
    /// The History row.
    pub generation_id: uuid::Uuid,
    /// The copy in the person's Studio folder in Assets; `None` when the copy
    /// failed and the row waits to be saved.
    pub document_id: Option<String>,
    /// Set when the History row could not be written: the image is still
    /// answered, and this records it on a retry.
    pub not_in_history: Option<crate::domain::models::PendingHistoryRecord>,
}
