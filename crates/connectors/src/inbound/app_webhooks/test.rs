use std::sync::Mutex;

use axum::body::Body;
use axum::http::Request;
use tower::ServiceExt;

use super::*;

/// One delivery as the route passed it on: endpoint, signature, body.
type Seen = (Uuid, Option<String>, Vec<u8>);

#[derive(Default)]
struct Receiver {
    seen: Mutex<Vec<Seen>>,
}

impl DeliveryReceiver for Receiver {
    async fn deliver(
        &self,
        endpoint_id: Uuid,
        signature: Option<&str>,
        body: &[u8],
        _now: i64,
    ) -> Result<Delivery, Report> {
        self.seen
            .lock()
            .unwrap()
            .push((endpoint_id, signature.map(str::to_owned), body.to_vec()));
        Ok(match signature {
            Some("good") => Delivery::Accepted,
            Some("again") => Delivery::Duplicate,
            Some("boom") => return Err(rootcause::report!("database down")),
            _ => Delivery::Refused,
        })
    }
}

async fn post(router: Router, id: &str, signature: Option<&str>) -> StatusCode {
    let mut request = Request::post(format!("/connectors/webhooks/{id}"));
    if let Some(signature) = signature {
        request = request.header("Stripe-Signature", signature);
    }
    router
        .oneshot(request.body(Body::from("{}")).unwrap())
        .await
        .unwrap()
        .status()
}

#[tokio::test]
async fn deliveries_pass_their_signature_and_body_and_answer_by_outcome() {
    let receiver = Arc::new(Receiver::default());
    let router = || app_webhooks_router::<_, ()>(Arc::clone(&receiver));
    let id = quewd_uuid::generate_uuid_v7();

    assert_eq!(
        post(router(), &id.to_string(), Some("good")).await,
        StatusCode::OK
    );
    assert_eq!(
        post(router(), &id.to_string(), Some("again")).await,
        StatusCode::OK
    );
    assert_eq!(
        post(router(), &id.to_string(), None).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        post(router(), &id.to_string(), Some("boom")).await,
        StatusCode::INTERNAL_SERVER_ERROR
    );
    // Not an endpoint id: never reaches the receiver.
    assert_eq!(
        post(router(), "not-a-uuid", Some("good")).await,
        StatusCode::BAD_REQUEST
    );

    let seen = receiver.seen.lock().unwrap();
    assert_eq!(seen.len(), 4);
    assert_eq!(seen[0], (id, Some("good".to_owned()), b"{}".to_vec()));
}
