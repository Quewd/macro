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
use crate::domain::ports::{AssetsShelf, Filed, StudioRepo, StudioService};
use crate::domain::service::{StudioImageHistory, StudioServiceImpl};
use image_generation::domain::ports::GeneratedImageHistory;

#[derive(Default)]
struct MemoryRepo {
    rows: Mutex<Vec<(String, StudioGeneration)>>,
    /// Each person's saved Studio folder.
    folders: Mutex<std::collections::HashMap<String, String>>,
    /// How many writes fail before writes go through again.
    failing_inserts: std::sync::atomic::AtomicUsize,
    /// Signalled when a row is linked to its copy.
    linked: tokio::sync::Notify,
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
        use std::sync::atomic::Ordering;
        if self
            .failing_inserts
            .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1))
            .is_ok()
        {
            return Err(MemoryErr);
        }
        // As in Postgres: a row id is taken once, whoever holds it.
        if self
            .rows
            .lock()
            .unwrap()
            .iter()
            .any(|(_, row)| row.id == g.id)
        {
            return Err(MemoryErr);
        }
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
            document_id: g.document_id.clone(),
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

    async fn get(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
    ) -> Result<Option<StudioGeneration>, MemoryErr> {
        Ok(self
            .rows
            .lock()
            .unwrap()
            .iter()
            .find(|(owner, row)| owner == user_id.as_ref() && row.id == id)
            .map(|(_, row)| row.clone()))
    }

    async fn set_document(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        id: uuid::Uuid,
        document_id: &str,
    ) -> Result<Option<StudioGeneration>, MemoryErr> {
        // As in Postgres: only an unlinked row of theirs takes a copy.
        let mut rows = self.rows.lock().unwrap();
        Ok(rows
            .iter_mut()
            .find(|(owner, row)| {
                owner == user_id.as_ref() && row.id == id && row.document_id.is_none()
            })
            .map(|(_, row)| {
                row.document_id = Some(document_id.to_string());
                self.linked.notify_one();
                row.clone()
            }))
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
        user_id: &QuewdUserIdStr<'_>,
    ) -> Result<Option<String>, MemoryErr> {
        Ok(self.folders.lock().unwrap().get(user_id.as_ref()).cloned())
    }

    async fn set_assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        folder_id: &str,
    ) -> Result<String, MemoryErr> {
        // The first folder saved is kept, as in Postgres.
        Ok(self
            .folders
            .lock()
            .unwrap()
            .entry(user_id.as_ref().to_string())
            .or_insert_with(|| folder_id.to_string())
            .clone())
    }

    async fn clear_assets_folder(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        folder_id: &str,
    ) -> Result<(), MemoryErr> {
        let mut folders = self.folders.lock().unwrap();
        if folders.get(user_id.as_ref()).map(String::as_str) == Some(folder_id) {
            folders.remove(user_id.as_ref());
        }
        Ok(())
    }
}

/// The stored image's address, as the static file service answers it.
const STORED_URL: &str = "https://static.example.test/file/00000000-0000-0000-0000-000000000000";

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
                url: STORED_URL.into(),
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
        .record(
            &person("studio-b@test.com"),
            "a blue whale",
            Some(ImageAspectRatio::Portrait),
            &image,
        )
        .await
        .unwrap()
        .generation_id;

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
    assert_eq!(row.url, STORED_URL);
    assert_eq!(row.static_file_id, Some(uuid::Uuid::nil()));
}

/// Stands in for Assets: folders and filed images, per person.
#[derive(Default)]
struct FakeShelf {
    /// Folders made, with the person each was made for.
    made: Mutex<Vec<(String, String)>>,
    /// Images filed: (person, folder, file name).
    filed: Mutex<Vec<(String, String, String)>>,
    /// Folders deleted in Assets.
    gone: Mutex<Vec<String>>,
    /// Copies taken back.
    removed: Mutex<Vec<String>>,
    /// Assets is down.
    down: bool,
    /// Another device links this row while this shelf is filing.
    other_device: Option<(Arc<MemoryRepo>, String, uuid::Uuid)>,
    /// Filing waits for this before it goes through (a slow Assets).
    hold: Option<Arc<tokio::sync::Notify>>,
    /// Signalled when a copy is taken back.
    took_back: tokio::sync::Notify,
}

fn owner(principal: &CreationPrincipal) -> String {
    principal.user().unwrap().as_ref().to_string()
}

#[async_trait::async_trait]
impl AssetsShelf for FakeShelf {
    async fn make_folder(&self, principal: &CreationPrincipal) -> anyhow::Result<String> {
        if self.down {
            anyhow::bail!("assets down");
        }
        let mut made = self.made.lock().unwrap();
        let folder = format!("folder-{}", made.len() + 1);
        made.push((owner(principal), folder.clone()));
        Ok(folder)
    }

    async fn file_image(
        &self,
        principal: &CreationPrincipal,
        folder_id: &str,
        file_name: &str,
        _image: &StoredGeneratedImage,
    ) -> anyhow::Result<Filed> {
        if self
            .gone
            .lock()
            .unwrap()
            .iter()
            .any(|gone| gone == folder_id)
        {
            return Ok(Filed::FolderGone);
        }
        if let Some(hold) = &self.hold {
            hold.notified().await;
        }
        if let Some((repo, user, id)) = &self.other_device {
            let user = QuewdUserIdStr::parse_from_str(user).unwrap();
            repo.set_document(&user, *id, "doc-other-device")
                .await
                .unwrap();
        }
        let mut filed = self.filed.lock().unwrap();
        filed.push((
            owner(principal),
            folder_id.to_string(),
            file_name.to_string(),
        ));
        Ok(Filed::Document(format!("doc-{}", filed.len())))
    }

    async fn remove(
        &self,
        _principal: &CreationPrincipal,
        document_id: &str,
    ) -> anyhow::Result<()> {
        self.removed.lock().unwrap().push(document_id.to_string());
        self.took_back.notify_one();
        Ok(())
    }

    async fn is_stored_image(&self, _static_file_id: uuid::Uuid) -> anyhow::Result<bool> {
        Ok(true)
    }

    fn stored_image_url(&self, static_file_id: uuid::Uuid) -> String {
        format!("https://static.example.test/file/{static_file_id}")
    }

    async fn owns(&self, principal: &CreationPrincipal, document_id: &str) -> bool {
        // Copies are named doc-1, doc-2, ... in filing order.
        let Some(index) = document_id
            .strip_prefix("doc-")
            .and_then(|n| n.parse::<usize>().ok())
        else {
            return false;
        };
        self.filed
            .lock()
            .unwrap()
            .get(index.wrapping_sub(1))
            .is_some_and(|(who, _, _)| *who == owner(principal))
    }
}

fn person(email: &str) -> CreationPrincipal {
    CreationPrincipal::User(format!("macro|{email}").try_into().unwrap())
}

async fn made_image() -> StoredGeneratedImage {
    FakeImages { refuse: false }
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
        .unwrap()
}

#[tokio::test]
async fn an_assistant_image_is_born_linked_to_its_copy_in_the_requesters_studio_folder() {
    let repo = Arc::new(MemoryRepo::default());
    let shelf = Arc::new(FakeShelf::default());
    let assistant = StudioImageHistory::new(repo.clone()).with_shelf(shelf.clone());
    let b = person("studio-b@test.com");

    let first = assistant
        .record(&b, "A Blue whale, at dusk!", None, &made_image().await)
        .await
        .unwrap();
    let second = assistant
        .record(&b, "a second whale", None, &made_image().await)
        .await
        .unwrap();

    assert_eq!(first.document_id.as_deref(), Some("doc-1"));
    assert_eq!(second.document_id.as_deref(), Some("doc-2"));
    // One Studio folder, made once, for B only; both images filed into it.
    let made = shelf.made.lock().unwrap().clone();
    assert_eq!(
        made,
        [(
            "macro|studio-b@test.com".to_string(),
            "folder-1".to_string()
        )]
    );
    let filed = shelf.filed.lock().unwrap().clone();
    assert_eq!(filed.len(), 2, "each image is copied exactly once");
    assert!(
        filed
            .iter()
            .all(|(who, folder, _)| who == "macro|studio-b@test.com" && folder == "folder-1")
    );
    let first_id = first.generation_id.simple().to_string();
    assert_eq!(
        filed[0].2,
        format!(
            "a-blue-whale-at-dusk-{}.png",
            &first_id[first_id.len() - 6..]
        )
    );
    // The History row already points at its copy: no device has to save it.
    let rows = repo.rows.lock().unwrap();
    assert_eq!(rows[0].1.document_id.as_deref(), Some("doc-1"));
    assert_eq!(rows[0].0, "macro|studio-b@test.com");
}

#[tokio::test]
async fn studio_generate_returns_a_row_already_in_assets() {
    let repo = Arc::new(MemoryRepo::default());
    let shelf = Arc::new(FakeShelf::default());
    let service = StudioServiceImpl::new(repo, Arc::new(FakeImages { refuse: false }))
        .with_shelf(shelf.clone());
    let made = service
        .generate_image(&principal(), request())
        .await
        .unwrap();
    assert_eq!(made.document_id.as_deref(), Some("doc-1"));
    assert_eq!(shelf.filed.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn a_deleted_studio_folder_is_replaced_once_and_the_image_filed_there() {
    let repo = Arc::new(MemoryRepo::default());
    let shelf = Arc::new(FakeShelf::default());
    let assistant = StudioImageHistory::new(repo.clone()).with_shelf(shelf.clone());
    let b = person("studio-b@test.com");
    assistant
        .record(&b, "one", None, &made_image().await)
        .await
        .unwrap();
    shelf.gone.lock().unwrap().push("folder-1".into());

    let again = assistant
        .record(&b, "two", None, &made_image().await)
        .await
        .unwrap();

    assert_eq!(again.document_id.as_deref(), Some("doc-2"));
    assert_eq!(shelf.filed.lock().unwrap()[1].1, "folder-2");
    assert_eq!(
        repo.folders
            .lock()
            .unwrap()
            .get("macro|studio-b@test.com")
            .map(String::as_str),
        Some("folder-2")
    );
}

#[tokio::test]
async fn when_assets_is_down_the_image_is_still_kept_in_history_unsaved() {
    let repo = Arc::new(MemoryRepo::default());
    let shelf = Arc::new(FakeShelf {
        down: true,
        ..FakeShelf::default()
    });
    let assistant = StudioImageHistory::new(repo.clone()).with_shelf(shelf);
    let kept = assistant
        .record(
            &person("studio-b@test.com"),
            "one",
            None,
            &made_image().await,
        )
        .await
        .unwrap();
    assert_eq!(kept.document_id, None);
    assert_eq!(repo.rows.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn two_images_at_once_for_a_new_person_share_one_studio_folder() {
    let repo = Arc::new(MemoryRepo::default());
    let shelf = Arc::new(FakeShelf::default());
    let assistant = StudioImageHistory::new(repo.clone()).with_shelf(shelf.clone());
    let b = person("studio-b@test.com");
    let (one, two) = (made_image().await, made_image().await);
    let (first, second) = tokio::join!(
        assistant.record(&b, "one", None, &one),
        assistant.record(&b, "two", None, &two),
    );
    assert!(first.unwrap().document_id.is_some());
    assert!(second.unwrap().document_id.is_some());
    let filed = shelf.filed.lock().unwrap().clone();
    assert_eq!(filed.len(), 2, "one copy per image, never two");
    let kept = repo
        .folders
        .lock()
        .unwrap()
        .get("macro|studio-b@test.com")
        .cloned()
        .unwrap();
    assert!(filed.iter().all(|(_, folder, _)| *folder == kept));
}

/// A row whose copy did not go through, as Assets being down leaves it.
async fn unsaved_row(repo: &Arc<MemoryRepo>, who: &CreationPrincipal) -> StudioGeneration {
    let down = Arc::new(FakeShelf {
        down: true,
        ..FakeShelf::default()
    });
    let kept = StudioImageHistory::new(repo.clone())
        .with_shelf(down)
        .record(who, "a red fox", None, &made_image().await)
        .await
        .unwrap();
    assert_eq!(kept.document_id, None);
    repo.rows.lock().unwrap()[0].1.clone()
}

#[tokio::test]
async fn retrying_an_unsaved_image_files_it_once() {
    let repo = Arc::new(MemoryRepo::default());
    let b = person("studio-b@test.com");
    let row = unsaved_row(&repo, &b).await;
    let shelf = Arc::new(FakeShelf::default());
    let service = StudioServiceImpl::new(repo.clone(), Arc::new(FakeImages { refuse: false }))
        .with_shelf(shelf.clone());

    let saved = service.save_to_assets(&b, row.id).await.unwrap();
    let again = service.save_to_assets(&b, row.id).await.unwrap();

    assert_eq!(saved.document_id.as_deref(), Some("doc-1"));
    assert_eq!(again.document_id.as_deref(), Some("doc-1"));
    assert_eq!(
        shelf.filed.lock().unwrap().len(),
        1,
        "an image in Assets is not copied again"
    );
}

#[tokio::test]
async fn when_another_device_links_first_only_the_copy_just_made_is_removed() {
    let repo = Arc::new(MemoryRepo::default());
    let b = person("studio-b@test.com");
    let row = unsaved_row(&repo, &b).await;
    let shelf = Arc::new(FakeShelf {
        other_device: Some((repo.clone(), "macro|studio-b@test.com".into(), row.id)),
        ..FakeShelf::default()
    });
    let service = StudioServiceImpl::new(repo.clone(), Arc::new(FakeImages { refuse: false }))
        .with_shelf(shelf.clone());

    let kept = service.save_to_assets(&b, row.id).await.unwrap();

    assert_eq!(kept.document_id.as_deref(), Some("doc-other-device"));
    assert_eq!(*shelf.removed.lock().unwrap(), ["doc-1"]);
}

#[tokio::test]
async fn nobody_saves_another_persons_image() {
    let repo = Arc::new(MemoryRepo::default());
    let row = unsaved_row(&repo, &person("studio-a@test.com")).await;
    let shelf = Arc::new(FakeShelf::default());
    let service = StudioServiceImpl::new(repo.clone(), Arc::new(FakeImages { refuse: false }))
        .with_shelf(shelf.clone());

    let refused = service
        .save_to_assets(&person("studio-b@test.com"), row.id)
        .await;

    assert!(matches!(refused, Err(StudioError::NotFound)));
    assert!(shelf.filed.lock().unwrap().is_empty());
    assert!(shelf.made.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_link_never_replaces_the_first_copy() {
    let repo = Arc::new(MemoryRepo::default());
    let a = person("studio-a@test.com");
    let row = unsaved_row(&repo, &a).await;
    let service = StudioServiceImpl::new(repo.clone(), Arc::new(FakeImages { refuse: false }));
    let user = QuewdUserIdStr::parse_from_str("macro|studio-a@test.com").unwrap();

    let first = service
        .set_document(&user, row.id, "doc-first".into())
        .await
        .unwrap();
    let second = service
        .set_document(&user, row.id, "doc-second".into())
        .await
        .unwrap();

    assert_eq!(first.document_id.as_deref(), Some("doc-first"));
    assert_eq!(second.document_id.as_deref(), Some("doc-first"));
}

fn studio_service(
    repo: &Arc<MemoryRepo>,
    shelf: &Arc<FakeShelf>,
) -> StudioServiceImpl<Arc<MemoryRepo>, FakeImages> {
    StudioServiceImpl::new(repo.clone(), Arc::new(FakeImages { refuse: false }))
        .with_shelf(shelf.clone())
}

#[tokio::test(start_paused = true)]
async fn a_slow_copy_never_holds_up_the_image_and_is_linked_when_it_lands() {
    let repo = Arc::new(MemoryRepo::default());
    let hold = Arc::new(tokio::sync::Notify::new());
    let shelf = Arc::new(FakeShelf {
        hold: Some(hold.clone()),
        ..FakeShelf::default()
    });
    let assistant = StudioImageHistory::new(repo.clone()).with_shelf(shelf.clone());
    let b = person("studio-b@test.com");

    let started = tokio::time::Instant::now();
    let recorded = assistant
        .record(&b, "a whale", None, &made_image().await)
        .await
        .unwrap();
    // Answered at the time limit, kept in History, not yet in Assets.
    assert_eq!(started.elapsed(), crate::domain::service::ASSETS_COPY_LIMIT);
    assert_eq!(recorded.document_id, None);
    assert_eq!(recorded.not_in_history, None);

    // Assets catches up: the late copy is linked to that row, not lost.
    hold.notify_one();
    repo.linked.notified().await;
    let who = QuewdUserIdStr::parse_from_str("macro|studio-b@test.com").unwrap();
    let row = repo
        .get(&who, recorded.generation_id)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(row.document_id.as_deref(), Some("doc-1"));
    assert!(shelf.removed.lock().unwrap().is_empty());
}

#[tokio::test(start_paused = true)]
async fn a_late_copy_with_no_row_to_link_is_taken_back() {
    let repo = Arc::new(MemoryRepo::default());
    repo.failing_inserts
        .store(2, std::sync::atomic::Ordering::SeqCst);
    let hold = Arc::new(tokio::sync::Notify::new());
    let shelf = Arc::new(FakeShelf {
        hold: Some(hold.clone()),
        ..FakeShelf::default()
    });
    let assistant = StudioImageHistory::new(repo.clone()).with_shelf(shelf.clone());

    let recorded = assistant
        .record(
            &person("studio-b@test.com"),
            "a whale",
            None,
            &made_image().await,
        )
        .await
        .unwrap();
    assert!(recorded.not_in_history.is_some());

    hold.notify_one();
    shelf.took_back.notified().await;
    assert_eq!(shelf.removed.lock().unwrap().clone(), ["doc-1"]);
}

#[tokio::test]
async fn a_row_that_cannot_be_written_comes_back_with_its_copy_and_a_retry_links_that_copy() {
    let repo = Arc::new(MemoryRepo::default());
    let shelf = Arc::new(FakeShelf::default());
    let assistant = StudioImageHistory::new(repo.clone()).with_shelf(shelf.clone());
    let b = person("studio-b@test.com");
    repo.failing_inserts
        .store(2, std::sync::atomic::Ordering::SeqCst);

    // The image is still answered, with what a retry needs.
    let recorded = assistant
        .record(&b, "a whale", None, &made_image().await)
        .await
        .unwrap();
    let pending = recorded.not_in_history.expect("not in history");
    assert_eq!(pending.document_id.as_deref(), Some("doc-1"));
    assert_eq!(pending.generation_id, recorded.generation_id);
    assert!(repo.rows.lock().unwrap().is_empty());

    // The retry writes the row and links the copy already made: no upload.
    let service = studio_service(&repo, &shelf);
    let row = service.record(&b, pending.clone()).await.unwrap();
    assert_eq!(row.id, pending.generation_id);
    assert_eq!(row.document_id.as_deref(), Some("doc-1"));
    assert_eq!(shelf.filed.lock().unwrap().len(), 1, "never a second copy");
    assert!(
        shelf.removed.lock().unwrap().is_empty(),
        "no copy left behind"
    );

    // Sent again (two devices), it is still one row.
    let again = service.record(&b, pending).await.unwrap();
    assert_eq!(again, row);
    assert_eq!(repo.rows.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn a_retry_never_writes_links_or_reads_another_persons_rows_or_copies() {
    let repo = Arc::new(MemoryRepo::default());
    let shelf = Arc::new(FakeShelf::default());
    let service = studio_service(&repo, &shelf);
    let a = person("studio-a@test.com");
    let b = person("studio-b@test.com");

    // A's image, in A's History and A's Studio folder (doc-1).
    let a_row = service.generate_image(&a, request()).await.unwrap();
    assert_eq!(a_row.document_id.as_deref(), Some("doc-1"));
    let a_record = image_generation::domain::models::PendingHistoryRecord {
        generation_id: a_row.id,
        static_file_id: uuid::Uuid::nil(),
        url: STORED_URL.into(),
        prompt: "a red fox".into(),
        aspect_ratio: Some("3:4".into()),
        width: Some(768),
        height: Some(1024),
        document_id: Some("doc-1".into()),
    };

    // B sends A's row id: A's row is untouched and B gets nothing of A's.
    let error = service.record(&b, a_record.clone()).await.unwrap_err();
    assert!(matches!(error, StudioError::NotRecorded(_)), "{error:?}");
    let a_now = repo.rows.lock().unwrap().clone();
    assert_eq!(
        a_now,
        [("macro|studio-a@test.com".to_string(), a_row.clone())]
    );

    // B sends A's copy under a fresh row: B's row never links A's document.
    let b_row = service
        .record(
            &b,
            image_generation::domain::models::PendingHistoryRecord {
                generation_id: uuid::Uuid::now_v7(),
                ..a_record
            },
        )
        .await
        .unwrap();
    assert_ne!(b_row.document_id.as_deref(), Some("doc-1"));
    assert_eq!(b_row.document_id.as_deref(), Some("doc-2"));
    let filed = shelf.filed.lock().unwrap().clone();
    assert_eq!(filed[1].0, "macro|studio-b@test.com");
}

#[tokio::test]
async fn studio_generate_writes_one_row_per_image() {
    let repo = Arc::new(MemoryRepo::default());
    let shelf = Arc::new(FakeShelf::default());
    let service = studio_service(&repo, &shelf);
    service
        .generate_image(&person("studio-a@test.com"), request())
        .await
        .unwrap();
    assert_eq!(repo.rows.lock().unwrap().len(), 1);
    assert_eq!(shelf.filed.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn a_retried_record_must_be_a_stored_image_plainly_described() {
    let repo = Arc::new(MemoryRepo::default());
    let shelf = Arc::new(FakeShelf::default());
    let service = studio_service(&repo, &shelf);
    let good = image_generation::domain::models::PendingHistoryRecord {
        generation_id: uuid::Uuid::now_v7(),
        static_file_id: uuid::Uuid::nil(),
        url: STORED_URL.into(),
        prompt: "a whale".into(),
        aspect_ratio: None,
        width: None,
        height: None,
        document_id: None,
    };
    for bad in [
        image_generation::domain::models::PendingHistoryRecord {
            aspect_ratio: Some("2:1".into()),
            ..good.clone()
        },
        image_generation::domain::models::PendingHistoryRecord {
            prompt: " ".into(),
            ..good.clone()
        },
    ] {
        let error = service
            .record(&person("studio-a@test.com"), bad)
            .await
            .unwrap_err();
        assert!(matches!(error, StudioError::BadRequest(_)));
    }
    assert!(repo.rows.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_retried_record_never_stores_an_address_the_caller_sent() {
    let repo = Arc::new(MemoryRepo::default());
    let shelf = Arc::new(FakeShelf::default());
    let service = studio_service(&repo, &shelf);
    let id = uuid::Uuid::now_v7();
    for (n, url) in [
        format!("https://anything.example/file/{id}"),
        "javascript:alert(1)".to_string(),
        String::new(),
    ]
    .into_iter()
    .enumerate()
    {
        let generation_id = uuid::Uuid::now_v7();
        let row = service
            .record(
                &person("studio-a@test.com"),
                image_generation::domain::models::PendingHistoryRecord {
                    generation_id,
                    static_file_id: id,
                    url,
                    prompt: format!("a whale {n}"),
                    aspect_ratio: None,
                    width: None,
                    height: None,
                    document_id: None,
                },
            )
            .await
            .unwrap();
        // The row's address is the stored file's own, built on the server.
        assert_eq!(row.url, format!("https://static.example.test/file/{id}"));
        assert_eq!(row.static_file_id, Some(id));
    }
}
