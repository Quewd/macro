use super::*;
use crate::domain::models::{ImageAspectRatio, StoredImage};
use ai_billing::{AiAdmissionError, DenyReason};
use axum::body::{Body, to_bytes};
use axum::http::Request;
use model_owner::CreationPrincipal;
use model_user::UserContext;
use quewd_authorization::{InternalIdentityClaims, QuewdAuthorizationError};
use rootcause::Report;
use serde_json::{Value, json};
use std::sync::Mutex;
use tower::ServiceExt as _;
use uuid::Uuid;

const USER_ID: &str = "macro|painter@example.com";
const STATIC_FILE_ID: Uuid = Uuid::from_u128(0x123);

/// Admits the one token `valid`, as the user above.
#[derive(Clone)]
struct TestAuthorizationService;

impl QuewdAuthorizationService for TestAuthorizationService {
    async fn authorize(&self, jwt: &str) -> Result<UserContext, Report<QuewdAuthorizationError>> {
        if jwt != "valid" {
            return Err(Report::new(QuewdAuthorizationError::InvalidCredentials));
        }
        Ok(UserContext {
            user_id: USER_ID.to_owned(),
            fusion_user_id: "fusion-painter".to_owned(),
            permissions: None,
            organization_id: None,
        })
    }

    async fn authorize_identity(
        &self,
        jwt: &str,
    ) -> Result<quewd_authorization::ValidatedCredential, Report<QuewdAuthorizationError>> {
        self.authorize(jwt)
            .await
            .map(quewd_authorization::ValidatedCredential::session)
    }

    async fn authorize_internal(
        &self,
        _provided_key: &str,
        _claims: InternalIdentityClaims,
    ) -> Result<Option<UserContext>, Report<QuewdAuthorizationError>> {
        Err(Report::new(QuewdAuthorizationError::InvalidCredentials))
    }
}

/// A canned result for the stub service.
type Outcome = fn() -> Result<StoredGeneratedImage, GenerateImageError>;

/// Records each request and answers with a canned result.
struct StubService {
    result: Outcome,
    requests: Mutex<Vec<(CreationPrincipal, NewGeneratedImage)>>,
}

impl ImageGenerationService for StubService {
    async fn create_generated_image(
        &self,
        principal: &CreationPrincipal,
        image: NewGeneratedImage,
    ) -> Result<StoredGeneratedImage, GenerateImageError> {
        self.requests
            .lock()
            .unwrap()
            .push((principal.clone(), image));
        (self.result)()
    }
}

fn stored() -> Result<StoredGeneratedImage, GenerateImageError> {
    Ok(StoredGeneratedImage {
        markdown: "markup".to_string(),
        static_file: StoredImage {
            id: STATIC_FILE_ID,
            url: "https://static.example/file/123".to_string(),
        },
        mime_type: "image/png".to_string(),
        size_bytes: 2048,
        width: 1024,
        height: 576,
        note: None,
    })
}

fn router(result: Outcome) -> (Router, Arc<StubService>) {
    let service = Arc::new(StubService {
        result,
        requests: Mutex::default(),
    });
    let router = image_generation_router(ImageGenerationRouterState {
        service: service.clone(),
        authorization_state: QuewdAuthorizationState::new(Arc::new(TestAuthorizationService)),
        non_user_owners: NonUserOwners::Disabled,
        history: None,
    });
    (router, service)
}

/// Remembers whose History each image went to and answers it filed.
#[derive(Default)]
struct KeptImages {
    owners: Mutex<Vec<CreationPrincipal>>,
}

#[async_trait::async_trait]
impl crate::domain::ports::GeneratedImageHistory for KeptImages {
    async fn record(
        &self,
        principal: &CreationPrincipal,
        _prompt: &str,
        _aspect_ratio: Option<ImageAspectRatio>,
        _image: &StoredGeneratedImage,
    ) -> anyhow::Result<crate::domain::ports::RecordedImage> {
        self.owners.lock().unwrap().push(principal.clone());
        Ok(crate::domain::ports::RecordedImage {
            generation_id: Uuid::from_u128(0x42),
            document_id: Some("doc-1".to_string()),
            not_in_history: None,
        })
    }
}

#[tokio::test]
async fn an_sdk_image_is_kept_in_the_callers_studio_history_and_assets() {
    let service = Arc::new(StubService {
        result: stored,
        requests: Mutex::default(),
    });
    let kept = Arc::new(KeptImages::default());
    let router = image_generation_router(ImageGenerationRouterState {
        service,
        authorization_state: QuewdAuthorizationState::new(Arc::new(TestAuthorizationService)),
        non_user_owners: NonUserOwners::Disabled,
        history: Some(kept.clone()),
    });
    let response = router
        .oneshot(request(Some("valid"), json!({"prompt": "a lighthouse"})))
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);
    let body = json_body(response).await;
    assert_eq!(body["studioGenerationId"], json!(Uuid::from_u128(0x42)));
    assert_eq!(body["savedToAssets"], json!(true));
    assert_eq!(
        kept.owners.lock().unwrap().as_slice(),
        [CreationPrincipal::User(
            USER_ID.to_string().try_into().unwrap()
        )]
    );
}

fn request(token: Option<&str>, body: Value) -> Request<Body> {
    let builder = Request::builder()
        .uri("/images/generate")
        .method("POST")
        .header("content-type", "application/json");
    let builder = match token {
        Some(token) => builder.header("authorization", format!("Bearer {token}")),
        None => builder,
    };
    builder.body(Body::from(body.to_string())).unwrap()
}

async fn json_body(response: Response) -> Value {
    serde_json::from_slice(&to_bytes(response.into_body(), usize::MAX).await.unwrap()).unwrap()
}

#[tokio::test]
async fn generates_as_the_caller_and_returns_the_stored_image() {
    let (router, service) = router(stored);
    let document = Uuid::from_u128(0x456);
    let response = router
        .oneshot(request(
            Some("valid"),
            json!({
                "prompt": "a lighthouse at dusk",
                "aspectRatio": "widescreen",
                "referenceImages": [
                    {"type": "document", "id": document},
                    {"type": "staticFile", "id": STATIC_FILE_ID},
                ],
            }),
        ))
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        json_body(response).await,
        json!({
            "staticFileId": STATIC_FILE_ID,
            "url": "https://static.example/file/123",
            "mimeType": "image/png",
            "sizeBytes": 2048,
            "width": 1024,
            "height": 576,
        })
    );
    let requests = service.requests.lock().unwrap();
    let [(principal, image)] = requests.as_slice() else {
        panic!("expected one request, got {}", requests.len());
    };
    assert_eq!(
        principal,
        &CreationPrincipal::User(USER_ID.to_string().try_into().unwrap())
    );
    assert_eq!(image.prompt, "a lighthouse at dusk");
    assert_eq!(image.aspect_ratio, Some(ImageAspectRatio::Widescreen));
    assert_eq!(
        image.reference_images,
        [
            ImageReference::Document(document),
            ImageReference::StaticFile(STATIC_FILE_ID),
        ]
    );
}

#[tokio::test]
async fn rejects_unauthenticated_callers_before_generating() {
    let (router, service) = router(stored);
    let response = router
        .oneshot(request(None, json!({"prompt": "a lighthouse"})))
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    assert!(service.requests.lock().unwrap().is_empty());
}

#[tokio::test]
async fn rejects_malformed_bodies_with_a_coded_error() {
    let (router, service) = router(stored);
    let response = router
        .oneshot(request(
            Some("valid"),
            json!({"prompt": "a lighthouse", "aspectRatio": "panoramic"}),
        ))
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    assert_eq!(json_body(response).await["code"], "invalid_image_request");
    assert!(service.requests.lock().unwrap().is_empty());
}

#[tokio::test]
async fn maps_domain_failures_to_statuses_and_codes() {
    let cases: [(Outcome, StatusCode, &str); 5] = [
        (
            || {
                Err(GenerateImageError::BadRequest(
                    "prompt must not be empty".to_string(),
                ))
            },
            StatusCode::BAD_REQUEST,
            "invalid_image_request",
        ),
        (
            || Err(AiAdmissionError::Denied(DenyReason::AllowanceExhausted).into()),
            StatusCode::PAYMENT_REQUIRED,
            DenyReason::AllowanceExhausted.code(),
        ),
        (
            || Err(ReadImageError::Unauthorized.into()),
            StatusCode::FORBIDDEN,
            "reference_not_accessible",
        ),
        (
            || Err(ImageGenerationError::Refused("unsafe prompt".to_string()).into()),
            StatusCode::UNPROCESSABLE_ENTITY,
            "image_refused",
        ),
        (
            || Err(ImageGenerationError::Provider(anyhow::anyhow!("api key leaked")).into()),
            StatusCode::BAD_GATEWAY,
            "image_provider_error",
        ),
    ];
    for (result, status, code) in cases {
        let (router, _) = router(result);
        let response = router
            .oneshot(request(Some("valid"), json!({"prompt": "a lighthouse"})))
            .await
            .unwrap();
        assert_eq!(response.status(), status, "{code}");
        let body = json_body(response).await;
        assert_eq!(body["code"], code);
        assert!(
            !body["error"].as_str().unwrap().contains("api key"),
            "provider diagnostics must not reach the caller"
        );
    }
}

/// `a` is A in person, `b-agent` is B's agent (iQ code mode, a Quewd API
/// token signed for a bot), `b-manager` is A holding an account manager's
/// credential for B.
#[derive(Clone)]
struct ActingFor;

const PERSON_A: &str = "macro|painter-a@example.com";
const PERSON_B: &str = "macro|painter-b@example.com";

impl QuewdAuthorizationService for ActingFor {
    async fn authorize(&self, jwt: &str) -> Result<UserContext, Report<QuewdAuthorizationError>> {
        let user_id = match jwt {
            "a" => PERSON_A,
            "b-agent" | "b-manager" => PERSON_B,
            _ => return Err(Report::new(QuewdAuthorizationError::InvalidCredentials)),
        };
        Ok(UserContext {
            user_id: user_id.to_owned(),
            fusion_user_id: format!("fusion-{jwt}"),
            permissions: None,
            organization_id: None,
        })
    }

    async fn authorize_identity(
        &self,
        jwt: &str,
    ) -> Result<quewd_authorization::ValidatedCredential, Report<QuewdAuthorizationError>> {
        let mut credential = self
            .authorize(jwt)
            .await
            .map(quewd_authorization::ValidatedCredential::session)?;
        match jwt {
            "b-agent" => {
                credential.origin = quewd_authorization::CredentialOrigin::QuewdApiJwt;
                credential.identity.agent_id =
                    Some(bot_id::BotId::new_from_uuid(Uuid::from_u128(0xB07)));
            }
            "b-manager" => {
                credential.origin = quewd_authorization::CredentialOrigin::AccountManager(
                    quewd_authorization::AccountManagerCredential {
                        grant_id: Uuid::nil(),
                        manager_user_id: PERSON_A.to_string().try_into().unwrap(),
                    },
                );
            }
            _ => {}
        }
        Ok(credential)
    }

    async fn authorize_internal(
        &self,
        _provided_key: &str,
        _claims: InternalIdentityClaims,
    ) -> Result<Option<UserContext>, Report<QuewdAuthorizationError>> {
        Err(Report::new(QuewdAuthorizationError::InvalidCredentials))
    }
}

/// The person charged for each image is the one whose History keeps it,
/// whoever's hand made the call: A in person, B's agent, or a manager
/// acting for B. No call records into another person's History.
#[tokio::test]
async fn each_image_is_kept_only_by_the_person_charged_for_it() {
    let service = Arc::new(StubService {
        result: stored,
        requests: Mutex::default(),
    });
    let kept = Arc::new(KeptImages::default());
    let router = image_generation_router(ImageGenerationRouterState {
        service: service.clone(),
        authorization_state: QuewdAuthorizationState::new(Arc::new(ActingFor)),
        non_user_owners: NonUserOwners::Disabled,
        history: Some(kept.clone()),
    });
    let mut expected = Vec::new();
    for (token, person) in [
        ("b-agent", PERSON_B),
        ("a", PERSON_A),
        ("b-manager", PERSON_B),
    ] {
        let response = router
            .clone()
            .oneshot(request(Some(token), json!({"prompt": "a lighthouse"})))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK, "{token}");
        expected.push(person.to_string());
    }

    let charged: Vec<String> = service
        .requests
        .lock()
        .unwrap()
        .iter()
        .map(|(principal, _)| principal.user().unwrap().as_ref().to_string())
        .collect();
    let kept_by: Vec<String> = kept
        .owners
        .lock()
        .unwrap()
        .iter()
        .map(|principal| principal.user().unwrap().as_ref().to_string())
        .collect();
    assert_eq!(charged, expected, "each call is charged to its own person");
    assert_eq!(
        kept_by, expected,
        "each image is kept only by the person charged"
    );
    // B's agent acts for B, and is named as who did it.
    assert!(matches!(
        kept.owners.lock().unwrap()[0],
        CreationPrincipal::BotForUser { .. }
    ));
}

/// Answers every image as made but not written to History.
struct HistoryDown;

#[async_trait::async_trait]
impl crate::domain::ports::GeneratedImageHistory for HistoryDown {
    async fn record(
        &self,
        _principal: &CreationPrincipal,
        prompt: &str,
        _aspect_ratio: Option<ImageAspectRatio>,
        image: &StoredGeneratedImage,
    ) -> anyhow::Result<crate::domain::ports::RecordedImage> {
        let pending = crate::domain::models::PendingHistoryRecord {
            generation_id: Uuid::from_u128(0x43),
            static_file_id: image.static_file.id,
            url: image.static_file.url.clone(),
            prompt: prompt.to_string(),
            aspect_ratio: None,
            width: Some(image.width),
            height: Some(image.height),
            document_id: Some("doc-1".to_string()),
        };
        Ok(crate::domain::ports::RecordedImage {
            generation_id: pending.generation_id,
            document_id: pending.document_id.clone(),
            not_in_history: Some(pending),
        })
    }
}

#[tokio::test]
async fn an_image_not_written_to_history_is_still_answered_with_its_retry() {
    let router = image_generation_router(ImageGenerationRouterState {
        service: Arc::new(StubService {
            result: stored,
            requests: Mutex::default(),
        }),
        authorization_state: QuewdAuthorizationState::new(Arc::new(TestAuthorizationService)),
        non_user_owners: NonUserOwners::Disabled,
        history: Some(Arc::new(HistoryDown)),
    });
    let response = router
        .oneshot(request(Some("valid"), json!({"prompt": "a lighthouse"})))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let body = json_body(response).await;
    assert_eq!(body["url"], json!("https://static.example/file/123"));
    assert_eq!(body.get("studioGenerationId"), None);
    assert_eq!(
        body["historyRetry"]["generationId"],
        json!(Uuid::from_u128(0x43))
    );
    assert_eq!(body["historyRetry"]["documentId"], json!("doc-1"));
}
