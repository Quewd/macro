use axum::{body::Body, http::Request};
use tower::ServiceExt;

use super::*;
use crate::domain::store_purchases::Refusal;

fn status(error: StoreRouteError) -> StatusCode {
    error.into_response().status()
}

#[test]
fn refusals_map_to_codes_the_app_can_act_on() {
    assert_eq!(status(StoreRouteError::Off), StatusCode::NOT_FOUND);
    assert_eq!(status(StoreRouteError::BadProof), StatusCode::BAD_REQUEST);
    assert_eq!(
        status(StoreRouteError::Refused(Refusal::WrongOwner("1".into()))),
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        status(StoreRouteError::Refused(Refusal::AlreadyLinked("1".into()))),
        StatusCode::CONFLICT
    );
    assert_eq!(
        status(StoreRouteError::Refused(Refusal::UnknownProduct(
            "p".into()
        ))),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        status(StoreRouteError::Refused(Refusal::Sandbox)),
        StatusCode::FORBIDDEN
    );
    assert_eq!(status(StoreRouteError::Upstream), StatusCode::BAD_GATEWAY);
    // Our own failure is retryable, never a grant.
    assert_eq!(
        status(StoreRouteError::Internal),
        StatusCode::SERVICE_UNAVAILABLE
    );
}

#[test]
fn store_failures_split_into_bad_proof_and_upstream() {
    assert!(matches!(
        StoreRouteError::from(AppleError::UntrustedChain),
        StoreRouteError::BadProof
    ));
    assert!(matches!(
        StoreRouteError::from(GooglePlayError::Status(404)),
        StoreRouteError::Upstream
    ));
}

#[tokio::test]
async fn the_store_routes_are_documented() {
    let response = crate::api::swagger_ui()
        .oneshot(
            Request::builder()
                .uri("/api-doc/openapi.json")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    let text = String::from_utf8_lossy(&bytes);
    for path in [
        "/user/store/config",
        "/user/store/verify",
        "/user/store/restore",
    ] {
        assert!(text.contains(path), "{path}");
    }
}
