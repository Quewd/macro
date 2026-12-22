//! Composition of image generation with static file uploads and reference-image reads.
use super::{
    ToolDocumentService, ToolDocumentToolContext, ToolEntityAccessService, ToolProjectService,
};
use std::sync::Arc;

quewd_env_var::env_var! {
    /// Static file bucket, used only with local AWS.
    pub struct StaticStorageBucket;
}

quewd_env_var::env_var! {
    /// Internal service authentication for static file uploads.
    struct InternalApiKey;
}

/// Reference photos resolved by their owning domains.
pub type ToolImageReferenceReader =
    image_generation::outbound::references::AttachmentImageReferenceReader<
        documents::inbound::attachment::DocumentAttachmentService<
            ToolDocumentService,
            ToolEntityAccessService,
        >,
        static_file::inbound::attachment::StaticFileAttachmentService<
            static_file::outbound::CdnStaticFileRepo,
        >,
    >;

/// Image generation service composed with the static file upload capability.
pub type ToolImageGenerationService = image_generation::domain::service::ImageGenerationServiceImpl<
    image_generation::outbound::static_files::StaticFileImageStore,
    ToolImageReferenceReader,
>;

/// Image-generation context shared by all AI hosts.
pub type ToolImageGenerationToolContext =
    image_generation::inbound::toolset::ImageGenerationToolContext<ToolImageGenerationService>;

/// Compose static file uploads and document reference reads for image generation.
/// Every image the tool makes is kept for the person it was made for, in
/// their Studio History in `pool` and their Studio folder in Assets, exactly
/// like one made in Studio.
pub fn build_image_generation_tool_context(
    documents: &ToolDocumentToolContext,
    projects: Arc<ToolProjectService>,
    generator: Arc<dyn image_generation::domain::ports::ImageGenerator>,
    recorder: Arc<dyn ai_usage::UsageRecorder>,
    pool: sqlx::PgPool,
) -> anyhow::Result<ToolImageGenerationToolContext> {
    let cdn_base = cdn_base()?;
    let storage = static_file_service_client::StaticFileServiceClient::new(
        InternalApiKey::new()?.to_string(),
        quewd_service_urls::StaticFileServiceUrl::new()?.to_string(),
    );
    let history = studio_generations::domain::service::StudioImageHistory::new(
        studio_generations::outbound::pg_studio_repo::PgStudioRepo::new(pool),
    )
    .with_shelf(Arc::new(studio_assets_shelf(
        documents,
        projects,
        cdn_base.clone(),
        public_base()?,
    )));
    Ok(
        build_with_cdn(documents, generator, recorder, cdn_base, storage)
            .with_history(Arc::new(history)),
    )
}

/// Where the image tool keeps each image in the person's Assets: their
/// Studio folder. Studio's own Generate files through the same shelf.
pub fn build_studio_assets_shelf(
    documents: &ToolDocumentToolContext,
    projects: Arc<ToolProjectService>,
) -> anyhow::Result<super::studio_assets::StudioAssetsShelf> {
    Ok(studio_assets_shelf(
        documents,
        projects,
        cdn_base()?,
        public_base()?,
    ))
}

fn studio_assets_shelf(
    documents: &ToolDocumentToolContext,
    projects: Arc<ToolProjectService>,
    cdn_base: String,
    public_base: String,
) -> super::studio_assets::StudioAssetsShelf {
    super::studio_assets::StudioAssetsShelf::new(
        documents.clone(),
        projects,
        Arc::new(static_file::outbound::CdnStaticFileRepo::new(cdn_base)),
        public_base,
    )
}

/// The base the static file service stamps stored files' addresses with.
fn public_base() -> anyhow::Result<String> {
    Ok(quewd_service_urls::StaticFilePublicUrl::new()?.to_string())
}

/// Local service URLs address the API container, while public file bytes
/// live in the static-file bucket. Providers receive bytes from this reader.
fn cdn_base() -> anyhow::Result<String> {
    Ok(
        if let Some(local_aws) = quewd_aws_config::LocalAwsUrl::new() {
            format!(
                "{}/{}",
                local_aws.as_ref().trim_end_matches('/'),
                StaticStorageBucket::new()?.as_ref(),
            )
        } else {
            quewd_service_urls::StaticFileServiceUrl::new()?.to_string()
        },
    )
}

fn reference_reader(
    documents: &ToolDocumentToolContext,
    cdn_base: String,
) -> ToolImageReferenceReader {
    image_generation::outbound::references::AttachmentImageReferenceReader::new(
        documents::inbound::attachment::DocumentAttachmentService::new(
            documents.service.clone(),
            documents.entity_access_service.clone(),
            documents.lexical_client.clone(),
        ),
        static_file::inbound::attachment::StaticFileAttachmentService::new(Arc::new(
            static_file::outbound::CdnStaticFileRepo::new(cdn_base),
        )),
    )
}

fn build_with_cdn(
    documents: &ToolDocumentToolContext,
    generator: Arc<dyn image_generation::domain::ports::ImageGenerator>,
    recorder: Arc<dyn ai_usage::UsageRecorder>,
    cdn_base: String,
    storage: static_file_service_client::StaticFileServiceClient,
) -> ToolImageGenerationToolContext {
    let references = reference_reader(documents, cdn_base);
    image_generation::inbound::toolset::ImageGenerationToolContext::new(
        image_generation::domain::service::ImageGenerationServiceImpl::new(
            generator,
            image_generation::outbound::static_files::StaticFileImageStore::new(storage),
            Arc::new(
                image_generation::outbound::lexical::LexicalImageMarkdownComposer::new(
                    documents.lexical_client.clone(),
                ),
            ),
            recorder,
        )
        .with_reference_reader(references),
        documents.actor,
    )
}

/// Test context with an explicitly unconfigured image provider.
#[cfg(any(test, feature = "test-support"))]
pub fn build_image_generation_tool_context_test(
    documents: &ToolDocumentToolContext,
) -> ToolImageGenerationToolContext {
    build_with_cdn(
        documents,
        Arc::new(image_generation::domain::ports::UnconfiguredImageGenerator),
        Arc::new(ai_usage::NoOpUsageRecorder),
        "https://static.example.test".to_string(),
        static_file_service_client::StaticFileServiceClient::new(
            "test-key".to_string(),
            "https://static.example.test".to_string(),
        ),
    )
}
