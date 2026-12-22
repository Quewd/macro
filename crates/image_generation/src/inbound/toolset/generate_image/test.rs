use super::*;
use crate::domain::models::{ImageGenerationError, ReadImageError, SaveImageError};
use ai_toolset::schema::generate_validated_input_schema;

#[test]
fn schema_is_valid_and_optional_fields_default() {
    let schema = generate_validated_input_schema::<GenerateImage>().unwrap();
    assert_eq!(schema.name, "GenerateImage");
    let tool: GenerateImage = serde_json::from_value(serde_json::json!({
        "prompt": "a lighthouse at dusk"
    }))
    .unwrap();
    assert!(tool.aspect_ratio.is_none());
    assert!(tool.reference_images.is_none());

    let tool: GenerateImage = serde_json::from_value(serde_json::json!({
        "prompt": "a lighthouse at dusk", "aspectRatio": "widescreen"
    }))
    .unwrap();
    assert_eq!(
        tool.aspect_ratio.map(ImageAspectRatio::from),
        Some(ImageAspectRatio::Widescreen)
    );
}

#[test]
fn omitted_and_null_references_both_mean_text_only_generation() {
    for input in [
        serde_json::json!({ "prompt": "a lighthouse at dusk" }),
        serde_json::json!({ "prompt": "a lighthouse at dusk", "referenceImages": null }),
    ] {
        let tool: GenerateImage = serde_json::from_value(input).unwrap();
        assert!(tool.reference_images.is_none());
    }
}

#[test]
fn an_empty_reference_array_is_valid_and_contains_no_source_images() {
    let tool: GenerateImage = serde_json::from_value(serde_json::json!({
        "prompt": "a lighthouse at dusk", "referenceImages": []
    }))
    .unwrap();
    assert!(tool.reference_images.as_ref().is_some_and(Vec::is_empty));
    assert!(tool.reference_images.into_iter().flatten().next().is_none());
}

#[test]
fn reference_inputs_preserve_typed_identifiers_and_order() {
    let document_id = uuid::Uuid::from_u128(0x123);
    let static_file_id = uuid::Uuid::from_u128(0x456);
    let tool: GenerateImage = serde_json::from_value(serde_json::json!({
        "prompt": "edit the first photo using the second",
        "referenceImages": [
            { "type": "document", "id": document_id },
            { "type": "staticFile", "id": static_file_id },
        ]
    }))
    .unwrap();

    assert_eq!(
        tool.reference_images
            .into_iter()
            .flatten()
            .map(ImageReference::from)
            .collect::<Vec<_>>(),
        [
            ImageReference::Document(document_id),
            ImageReference::StaticFile(static_file_id)
        ]
    );
}

#[test]
fn reference_inputs_reject_unknown_sources_and_invalid_identifiers() {
    for reference in [
        serde_json::json!({ "type": "url", "id": uuid::Uuid::from_u128(0x123) }),
        serde_json::json!({ "type": "document", "id": "not-a-uuid" }),
        serde_json::json!({ "type": "staticFile", "id": "https://host/file/image" }),
        serde_json::json!({ "type": "document" }),
    ] {
        assert!(
            serde_json::from_value::<GenerateImage>(serde_json::json!({
                "prompt": "edit this photo", "referenceImages": [reference]
            }))
            .is_err()
        );
    }
}

#[test]
fn every_aspect_ratio_maps_to_a_provider_ratio() {
    for (name, ratio) in [
        ("square", "1:1"),
        ("landscape", "4:3"),
        ("portrait", "3:4"),
        ("widescreen", "16:9"),
        ("tall", "9:16"),
    ] {
        let aspect: AspectRatio = serde_json::from_value(serde_json::json!(name)).unwrap();
        assert_eq!(ImageAspectRatio::from(aspect).as_ratio(), ratio);
    }
}

#[test]
fn errors_describe_what_the_agent_can_do_about_them() {
    let description = |error: GenerateImageError| generate_error(error).description;
    assert_eq!(
        description(ImageGenerationError::Unavailable.into()),
        "image generation is not available in this workspace"
    );
    assert_eq!(
        description(ImageGenerationError::Refused("only text".to_string()).into()),
        "the image model did not return an image: only text"
    );
    assert_eq!(
        description(ImageGenerationError::Provider(anyhow::anyhow!("HTTP 429")).into()),
        "the image model request failed; try again shortly"
    );
    assert_eq!(
        description(GenerateImageError::BadRequest(
            "prompt must not be empty".to_string()
        )),
        "prompt must not be empty"
    );
    assert_eq!(
        description(SaveImageError::Internal(rootcause::report!("save failed")).into()),
        "the image was generated but could not be saved to Quewd"
    );
    for error in [
        ReadImageError::Unavailable,
        ReadImageError::Unauthorized,
        ReadImageError::NotImage,
    ] {
        let expected = error.to_string();
        assert_eq!(description(error.into()), expected);
    }
    assert_eq!(
        description(ReadImageError::Internal(rootcause::report!("private storage detail")).into()),
        "could not read a reference image; check its ID and access, then retry"
    );
}

#[test]
fn response_omits_an_absent_note() {
    let json = serde_json::to_value(GenerateImageResponse {
        static_file_id: "file".to_string(),
        url: "https://static.example/file/image".to_string(),
        mime_type: "image/png".to_string(),
        size_bytes: 3,
        width: Some(1536),
        height: Some(1024),
        markdown: None,
        note: None,
        studio_generation_id: None,
        saved_to_assets: None,
        history_retry: None,
    })
    .unwrap();
    assert_eq!(
        json,
        serde_json::json!({
            "staticFileId": "file",
            "url": "https://static.example/file/image",
            "mimeType": "image/png",
            "sizeBytes": 3,
            "width": 1536,
            "height": 1024
        })
    );
}

#[test]
fn response_forwards_markup_from_the_service() {
    let response = GenerateImageResponse::from(StoredGeneratedImage {
        static_file: crate::domain::models::StoredImage {
            id: uuid::Uuid::from_u128(123),
            url: "https://static.example/file/image".to_string(),
        },
        mime_type: "image/png".to_string(),
        size_bytes: 100,
        width: 1536,
        height: 1024,
        markdown: "markup returned by Lexical".to_string(),
        note: None,
    });
    assert_eq!(
        response.markdown.as_deref(),
        Some("markup returned by Lexical")
    );
    assert_eq!(response.width, Some(1536));
    assert_eq!(response.height, Some(1024));
}

mod studio_history {
    use super::super::super::ImageGenerationToolContext;
    use super::*;
    use crate::domain::models::StoredImage;
    use crate::domain::ports::{GeneratedImageHistory, RecordedImage};
    use ai_toolset::{AsyncTool, RequestContext, ServiceContext};
    use quewd_user_id::user_id::QuewdUserIdStr;
    use std::sync::{Arc, Mutex};

    const ALICE: &str = "macro|alice@example.test";
    const BOB: &str = "macro|bob@example.test";

    /// Makes a fixed image; never calls a model.
    struct FakeImages;

    impl ImageGenerationService for FakeImages {
        async fn create_generated_image(
            &self,
            _principal: &CreationPrincipal,
            _image: NewGeneratedImage,
        ) -> Result<StoredGeneratedImage, GenerateImageError> {
            Ok(StoredGeneratedImage {
                static_file: StoredImage {
                    id: uuid::Uuid::from_u128(7),
                    url: "https://static.example/file/7".to_string(),
                },
                mime_type: "image/png".to_string(),
                size_bytes: 3,
                width: 1024,
                height: 1024,
                markdown: "markup".to_string(),
                note: None,
            })
        }
    }

    /// Whose History, prompt, shape and stored file one record carried.
    type Recorded = (String, String, Option<ImageAspectRatio>, uuid::Uuid);

    /// Remembers whose History each record went to; fails when told to.
    #[derive(Default)]
    struct FakeHistory {
        records: Mutex<Vec<Recorded>>,
        fail: bool,
    }

    #[async_trait::async_trait]
    impl GeneratedImageHistory for FakeHistory {
        async fn record(
            &self,
            principal: &CreationPrincipal,
            prompt: &str,
            aspect_ratio: Option<ImageAspectRatio>,
            image: &StoredGeneratedImage,
        ) -> anyhow::Result<RecordedImage> {
            if self.fail {
                anyhow::bail!("history store down");
            }
            let user = principal.user().expect("the tool acts for a person");
            self.records.lock().unwrap().push((
                user.as_ref().to_string(),
                prompt.to_string(),
                aspect_ratio,
                image.static_file.id,
            ));
            Ok(RecordedImage {
                generation_id: uuid::Uuid::from_u128(42),
                document_id: Some("doc-1".to_string()),
                not_in_history: None,
            })
        }
    }

    fn context(
        history: Option<Arc<FakeHistory>>,
    ) -> ServiceContext<ImageGenerationToolContext<FakeImages>> {
        let mut context = ImageGenerationToolContext::new(
            FakeImages,
            bot_id::BotId::new_from_uuid(uuid::Uuid::nil()),
        );
        if let Some(history) = history {
            context = context.with_history(history);
        }
        ServiceContext(context)
    }

    fn request(user: &str) -> RequestContext {
        RequestContext::new(QuewdUserIdStr::try_from(user.to_owned()).unwrap())
    }

    fn tool() -> GenerateImage {
        serde_json::from_value(serde_json::json!({
            "prompt": "a lighthouse at dusk", "aspectRatio": "tall"
        }))
        .unwrap()
    }

    #[tokio::test]
    async fn each_image_lands_only_in_the_requesting_persons_history() {
        let history = Arc::new(FakeHistory::default());
        let for_bob = tool()
            .call(context(Some(history.clone())), request(BOB))
            .await
            .unwrap();
        let for_alice = tool()
            .call(context(Some(history.clone())), request(ALICE))
            .await
            .unwrap();

        assert_eq!(
            for_bob.studio_generation_id.as_deref(),
            Some(uuid::Uuid::from_u128(42).to_string().as_str())
        );
        assert!(for_alice.studio_generation_id.is_some());
        assert_eq!(for_bob.saved_to_assets, Some(true));
        let records = history.records.lock().unwrap();
        let owners: Vec<&str> = records.iter().map(|(user, ..)| user.as_str()).collect();
        assert_eq!(
            owners,
            [BOB, ALICE],
            "each call records under its own requester, never another"
        );
        assert_eq!(records[0].1, "a lighthouse at dusk");
        assert_eq!(records[0].2, Some(ImageAspectRatio::Tall));
        assert_eq!(records[0].3, uuid::Uuid::from_u128(7));
    }

    #[tokio::test]
    async fn a_failed_history_record_still_answers_the_image() {
        let history = Arc::new(FakeHistory {
            fail: true,
            ..FakeHistory::default()
        });
        let response = tool()
            .call(context(Some(history)), request(BOB))
            .await
            .unwrap();
        assert_eq!(response.url, "https://static.example/file/7");
        assert!(response.studio_generation_id.is_none());
        assert!(response.saved_to_assets.is_none());
    }

    #[tokio::test]
    async fn hosts_without_history_answer_no_history_id() {
        let response = tool().call(context(None), request(BOB)).await.unwrap();
        assert!(response.studio_generation_id.is_none());
        let json = serde_json::to_value(&response).unwrap();
        assert!(json.get("studioGenerationId").is_none());
    }
}
