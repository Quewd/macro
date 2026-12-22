//! The person's Studio folder in Assets, for images made anywhere in Quewd:
//! the folder is a project and each image an uploaded file document, made
//! with the same services as the CreateProject and UploadFile tools.

use std::sync::Arc;

use documents::domain::{create::upload::NewFileUpload, ports::DocumentService};
use entity_access::domain::{
    models::{BotAccessScope, EditAccessLevel, EntityType, OwnerAccessLevel, ViewAccessLevel},
    ports::EntityAccessService,
};
use image_generation::domain::models::StoredGeneratedImage;
use model_owner::CreationPrincipal;
use projects::domain::{models::ProjectError, ports::ProjectService};
use static_file::domain::ports::StaticFileRepo;
use studio_generations::domain::ports::{AssetsShelf, Filed};

use super::{ToolDocumentToolContext, ToolProjectService};

/// The folder's name in Assets, as Studio names it.
const FOLDER_NAME: &str = "Studio";

/// Names tried when a folder of that name is already there: "Studio",
/// "Studio (2)", "Studio (3)".
const FOLDER_NAME_ATTEMPTS: u32 = 3;

/// Files images into a person's Studio folder, acting for them as the
/// assistant bot, so the folder and files are owned by the person.
pub struct StudioAssetsShelf {
    documents: ToolDocumentToolContext,
    projects: Arc<ToolProjectService>,
    /// The made image's own bytes, exactly as stored (reference reads
    /// re-encode them for the model).
    images: Arc<static_file::outbound::CdnStaticFileRepo>,
    /// The browser-facing static file base the static file service stamps
    /// every stored file's permanent address with.
    public_base: String,
}

impl StudioAssetsShelf {
    /// A shelf over the document and project services the tools use.
    /// `public_base` is the static file service's public URL
    /// (`StaticFilePublicUrl`), the base of every stored file's address.
    pub fn new(
        documents: ToolDocumentToolContext,
        projects: Arc<ToolProjectService>,
        images: Arc<static_file::outbound::CdnStaticFileRepo>,
        public_base: String,
    ) -> Self {
        Self {
            documents,
            projects,
            images,
            public_base,
        }
    }

    fn acting(&self, principal: &CreationPrincipal) -> anyhow::Result<CreationPrincipal> {
        let user = principal
            .user()
            .ok_or_else(|| anyhow::anyhow!("a studio folder belongs to a person"))?;
        Ok(self.documents.creation_principal(user.clone()))
    }

    fn scope(&self, principal: &CreationPrincipal) -> anyhow::Result<BotAccessScope> {
        let user = principal
            .user()
            .ok_or_else(|| anyhow::anyhow!("a studio folder belongs to a person"))?;
        Ok(BotAccessScope::user(user.clone()))
    }

    /// Whether the folder is still there and not in the trash.
    async fn folder_live(&self, principal: &CreationPrincipal, folder_id: &str) -> bool {
        let Ok(scope) = self.scope(principal) else {
            return false;
        };
        let Ok(receipt) = self
            .documents
            .entity_access_service
            .generate_bot_entity_access_receipt::<ViewAccessLevel>(
                self.documents.actor,
                scope,
                folder_id,
                EntityType::Project,
            )
            .await
        else {
            return false;
        };
        self.projects
            .get_project(receipt)
            .await
            .is_ok_and(|project| project.project_metadata.deleted_at.is_none())
    }
}

fn folder_name(attempt: u32) -> String {
    if attempt == 1 {
        FOLDER_NAME.to_string()
    } else {
        format!("{FOLDER_NAME} ({attempt})")
    }
}

#[async_trait::async_trait]
impl AssetsShelf for StudioAssetsShelf {
    #[tracing::instrument(err, skip_all)]
    async fn make_folder(&self, principal: &CreationPrincipal) -> anyhow::Result<String> {
        let acting = self.acting(principal)?;
        let mut attempt = 1;
        loop {
            match self
                .projects
                .create_project(
                    &acting,
                    model::project::request::CreateProjectRequest {
                        name: folder_name(attempt),
                        project_parent_id: None,
                    },
                )
                .await
            {
                Ok(project) => return Ok(project.id),
                Err(ProjectError::Conflict(_)) if attempt < FOLDER_NAME_ATTEMPTS => attempt += 1,
                Err(error) => return Err(anyhow::anyhow!("studio folder not made: {error}")),
            }
        }
    }

    #[tracing::instrument(err, skip_all, fields(static_file_id = %image.static_file.id))]
    async fn file_image(
        &self,
        principal: &CreationPrincipal,
        folder_id: &str,
        file_name: &str,
        image: &StoredGeneratedImage,
    ) -> anyhow::Result<Filed> {
        if !self.folder_live(principal, folder_id).await {
            return Ok(Filed::FolderGone);
        }
        let receipt = self
            .documents
            .entity_access_service
            .generate_bot_entity_access_receipt::<EditAccessLevel>(
                self.documents.actor,
                self.scope(principal)?,
                folder_id,
                EntityType::Project,
            )
            .await
            .map_err(|error| anyhow::anyhow!("no edit access to the studio folder: {error}"))?;
        let acting = self.acting(principal)?;
        // The file is the one just made for this person, never a caller's id.
        let bytes = self
            .images
            .read(&image.static_file.id.to_string())
            .await
            .map_err(|error| anyhow::anyhow!("studio image not read back: {error}"))?;
        let created = self
            .documents
            .creator
            .upload_file(
                &acting,
                NewFileUpload {
                    file_name: file_name.to_string(),
                    bytes,
                    project: Some(receipt),
                },
            )
            .await
            .map_err(|error| anyhow::anyhow!("studio image not uploaded: {error}"))?;
        Ok(Filed::Document(created.document_id().to_string()))
    }

    #[tracing::instrument(err, skip_all)]
    async fn remove(&self, principal: &CreationPrincipal, document_id: &str) -> anyhow::Result<()> {
        let receipt = self
            .documents
            .entity_access_service
            .generate_bot_entity_access_receipt::<OwnerAccessLevel>(
                self.documents.actor,
                self.scope(principal)?,
                document_id,
                EntityType::Document,
            )
            .await
            .map_err(|error| anyhow::anyhow!("no owner access to the studio copy: {error}"))?;
        self.documents
            .service
            .delete_document(receipt, None)
            .await
            .map_err(|error| anyhow::anyhow!("studio copy not removed: {error}"))
    }

    #[tracing::instrument(err, skip_all, fields(%static_file_id))]
    async fn is_stored_image(&self, static_file_id: uuid::Uuid) -> anyhow::Result<bool> {
        let content_type = self
            .images
            .content_type(&static_file_id.to_string())
            .await?;
        Ok(content_type.type_().as_str() == "image")
    }

    fn stored_image_url(&self, static_file_id: uuid::Uuid) -> String {
        // The same address the static file service answers on upload:
        // `{public_url}/file/{id}`.
        format!(
            "{}/file/{static_file_id}",
            self.public_base.trim_end_matches('/')
        )
    }

    async fn owns(&self, principal: &CreationPrincipal, document_id: &str) -> bool {
        let Ok(scope) = self.scope(principal) else {
            return false;
        };
        self.documents
            .entity_access_service
            .generate_bot_entity_access_receipt::<OwnerAccessLevel>(
                self.documents.actor,
                scope,
                document_id,
                EntityType::Document,
            )
            .await
            .is_ok()
    }
}
