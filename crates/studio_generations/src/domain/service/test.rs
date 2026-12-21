use std::sync::{Arc, Mutex};

use image_generation::domain::models::{
    GenerateImageError, ImageAspectRatio, ImageGenerationError, NewGeneratedImage,
    StoredGeneratedImage, StoredImage,
};
use image_generation::domain::ports::ImageGenerationService;
use model_owner::CreationPrincipal;
use quewd_user_id::user_id::QuewdUserIdStr;

use crate::domain::models::{
    HistoryQuery, NewStudioGeneration, StudioError, StudioGeneration, StudioImageRequest,
};
use crate::domain::ports::{StudioRepo, StudioService};
use crate::domain::service::{StudioImageHistory, StudioServiceImpl};
use image_generation::domain::ports::GeneratedImageHistory;

#[derive(Default)]
struct MemoryRepo {
    rows: Mutex<Vec<(String, StudioGeneration)>>,
}

#[derive(Debug, thiserror::Error)]
#[error("memory")]
struct MemoryErr;

impl StudioRepo for Arc<MemoryRepo> {
    type Err = MemoryErr;

    async fn insert(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        g: &NewStudioGeneration,
    ) -> Result<StudioGeneration, MemoryErr> {
        let row = StudioGeneration {
            id: g.id,
            tool: g.tool.clone(),
            model: g.model.clone(),
            media_type: g.media_type,
            prompt: g.prompt.clone(),
            aspect_ratio: g.aspect_ratio.clone(),
            url: g.url.clone(),
            static_file_id: g.static_file_id,
            width: g.width,
            height: g.height,
            document_id: None,
            created_at: chrono::Utc::now(),
        };
        self.rows
            .lock()
            .unwrap()
            .push((user_id.as_ref().to_string(), row.clone()));
        Ok(row)
    }

    async fn list(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        query: &HistoryQuery,
    ) -> Result<Vec<StudioGeneration>, MemoryErr> {
        Ok(self
            .rows
            .lock()
            .unwrap()
            .iter()
            .rev()
            .filter(|(owner, _)| owner == user_id.as_ref())
            .map(|(_, row)| row.clone())
            .take(query.limit as usize + 1)
            .collect())
    }

    async fn set_document(
        &self,
        _user_id: &QuewdUserIdStr<'_>,
        _id: uuid::Uuid,
        _document_id: &str,
    ) -> Result<Option<StudioGeneration>, MemoryErr> {
        Ok(None)
    }

    async fn delete(
        &self,
        _user_id: &QuewdUserIdStr<'_>,
        _id: uuid::Uuid,
    ) -> Result<bool, MemoryErr> {
        Ok(false)
    }

    async fn assets_folder(
        &self,
        _user_id: &QuewdUserIdStr<'_>,
    ) -> Result<Option<String>, MemoryErr> {
        Ok(None)
    }

    async fn set_assets_folder(
        &self,
        _user_id: &QuewdUserIdStr<'_>,
        folder_id: &str,
    ) -> Result<String, MemoryErr> {
        Ok(folder_id.to_string())
    }

    async fn clear_assets_folder(
        &self,
        _user_id: &QuewdUserIdStr<'_>,
        _folder_id: &str,
    ) -> Result<(), MemoryErr> {
        Ok(())
    }
}

/// Stands in for the paid image model: never calls a provider.
struct FakeImages {
    refuse: bool,
}

impl ImageGenerationService for FakeImages {
    async fn create_generated_image(
        &self,
        _principal: &CreationPrincipal,
        image: NewGeneratedImage,
    ) -> Result<StoredGeneratedImage, GenerateImageError> {
        if self.refuse {
            return Err(GenerateImageError::Generation(
                ImageGenerationError::Refused("blocked".into()),
            ));
        }
        assert_eq!(image.aspect_ratio, Some(ImageAspectRatio::Portrait));
        Ok(StoredGeneratedImage {
            markdown: String::new(),
            static_file: StoredImage {
                id: uuid::Uuid::nil(),
                url: "https://static.example.test/fox.png".into(),
            },
            mime_type: "image/png".into(),
            size_bytes: 10,
            width: 768,
            height: 1024,
            note: None,
        })
    }
}

fn principal() -> CreationPrincipal {
    CreationPrincipal::User("macro|studio-a@test.com".to_string().try_into().unwrap())
}

fn request() -> StudioImageRequest {
    StudioImageRequest {
        prompt: "a red fox".into(),
        aspect_ratio: Some(ImageAspectRatio::Portrait),
        reference_images: vec![],
    }
}

#[tokio::test]
async fn a_generated_image_is_recorded_in_history() {
    let repo = Arc::new(MemoryRepo::default());
    let service = StudioServiceImpl::new(repo.clone(), Arc::new(FakeImages { refuse: false }));
    let made = service
        .generate_image(&principal(), request())
        .await
        .unwrap();
    assert_eq!(made.tool, "image");
    assert_eq!(made.model, "nano-banana");
    assert_eq!(made.aspect_ratio.as_deref(), Some("3:4"));
    assert_eq!((made.width, made.height), (Some(768), Some(1024)));

    let user = QuewdUserIdStr::parse_from_str("macro|studio-a@test.com").unwrap();
    let page = service
        .history(
            &user,
            HistoryQuery {
                tool: None,
                before: None,
                limit: 10,
            },
        )
        .await
        .unwrap();
    assert_eq!(page.generations, vec![made]);
    assert!(!page.has_more);
}

#[tokio::test]
async fn a_refused_image_records_nothing() {
    let repo = Arc::new(MemoryRepo::default());
    let service = StudioServiceImpl::new(repo.clone(), Arc::new(FakeImages { refuse: true }));
    let error = service
        .generate_image(&principal(), request())
        .await
        .unwrap_err();
    assert!(matches!(error, StudioError::Image(_)));
    assert!(repo.rows.lock().unwrap().is_empty());
}

#[tokio::test]
async fn history_reports_more_past_the_page_and_rejects_bad_tools() {
    let repo = Arc::new(MemoryRepo::default());
    let service = StudioServiceImpl::new(repo, Arc::new(FakeImages { refuse: false }));
    for _ in 0..3 {
        service
            .generate_image(&principal(), request())
            .await
            .unwrap();
    }
    let user = QuewdUserIdStr::parse_from_str("macro|studio-a@test.com").unwrap();
    let page = service
        .history(
            &user,
            HistoryQuery {
                tool: None,
                before: None,
                limit: 2,
            },
        )
        .await
        .unwrap();
    assert_eq!(page.generations.len(), 2);
    assert!(page.has_more);

    let bad = service
        .history(
            &user,
            HistoryQuery {
                tool: Some("Image; DROP".into()),
                before: None,
                limit: 2,
            },
        )
        .await;
    assert!(matches!(bad, Err(StudioError::BadRequest(_))));
}

fn history_query() -> HistoryQuery {
    HistoryQuery {
        tool: None,
        before: None,
        limit: 10,
    }
}

#[tokio::test]
async fn an_assistant_image_lands_only_in_its_requesters_history() {
    let repo = Arc::new(MemoryRepo::default());
    let service = StudioServiceImpl::new(repo.clone(), Arc::new(FakeImages { refuse: false }));
    let assistant = StudioImageHistory::new(repo.clone());
    let a = QuewdUserIdStr::parse_from_str("macro|studio-a@test.com").unwrap();
    let b = QuewdUserIdStr::parse_from_str("macro|studio-b@test.com").unwrap();

    // A makes one in Studio; B's assistant makes one for B.
    let in_studio = service
        .generate_image(&principal(), request())
        .await
        .unwrap();
    let image = FakeImages { refuse: false }
        .create_generated_image(
            &principal(),
            NewGeneratedImage {
                prompt: "a blue whale".into(),
                aspect_ratio: Some(ImageAspectRatio::Portrait),
                reference_images: vec![],
                agent_session_id: None,
            },
        )
        .await
        .unwrap();
    let id = assistant
        .record(&b, "a blue whale", Some(ImageAspectRatio::Portrait), &image)
        .await
        .unwrap();

    let a_page = service.history(&a, history_query()).await.unwrap();
    let b_page = service.history(&b, history_query()).await.unwrap();
    assert_eq!(a_page.generations, vec![in_studio]);
    assert_eq!(b_page.generations.len(), 1);
    let row = &b_page.generations[0];
    assert_eq!(row.id, id);
    // Recorded exactly like a Studio generation.
    assert_eq!(
        (row.tool.as_str(), row.model.as_str(), row.prompt.as_str()),
        ("image", "nano-banana", "a blue whale")
    );
    assert_eq!(row.aspect_ratio.as_deref(), Some("3:4"));
    assert_eq!(row.url, "https://static.example.test/fox.png");
    assert_eq!(row.static_file_id, Some(uuid::Uuid::nil()));
}
