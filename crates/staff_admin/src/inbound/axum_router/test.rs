//! Must not break: nobody without `write:admin_panel` reads admin data.

use std::sync::Arc;

use axum::{
    body::Body,
    http::{Request, StatusCode, header},
};
use http_body_util::BodyExt;
use model_user::UserContext;
use quewd_authorization::{
    InternalIdentityClaims, MacroAuthorizationError, MacroAuthorizationService,
    MacroAuthorizationState,
};
use rootcause::Report;
use serde_json::Value;
use tower::ServiceExt;

use crate::domain::{
    fakes::{ADMIN_ID, FakeRepo, OUTSIDER_ID},
    service::StaffAdminServiceImpl,
};
use crate::inbound::axum_router::{StaffAdminRouterState, staff_admin_router};

const ADMIN_JWT: &str = "admin";
const OUTSIDER_JWT: &str = "outsider";
const ROUTES: [&str; 3] = ["/users?q=ada", "/ai-usage?days=7", "/paypal-subscriptions"];

#[derive(Clone)]
struct FakeAuthorizationService;

impl MacroAuthorizationService for FakeAuthorizationService {
    async fn authorize(&self, jwt: &str) -> Result<UserContext, Report<MacroAuthorizationError>> {
        let user_id = match jwt {
            ADMIN_JWT => ADMIN_ID,
            OUTSIDER_JWT => OUTSIDER_ID,
            _ => return Err(Report::new(MacroAuthorizationError::InvalidCredentials)),
        };
        Ok(UserContext {
            user_id: user_id.to_string(),
            fusion_user_id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb".to_string(),
            permissions: None,
            organization_id: None,
        })
    }

    async fn authorize_identity(
        &self,
        jwt: &str,
    ) -> Result<quewd_authorization::ValidatedCredential, Report<MacroAuthorizationError>> {
        self.authorize(jwt)
            .await
            .map(quewd_authorization::ValidatedCredential::session)
    }

    async fn authorize_internal(
        &self,
        _provided_key: &str,
        _claims: InternalIdentityClaims,
    ) -> Result<Option<UserContext>, Report<MacroAuthorizationError>> {
        Err(Report::new(MacroAuthorizationError::InvalidCredentials))
    }
}

fn router() -> axum::Router {
    staff_admin_router(StaffAdminRouterState {
        service: Arc::new(StaffAdminServiceImpl::new(FakeRepo::default())),
        authorization_state: MacroAuthorizationState::new(Arc::new(FakeAuthorizationService)),
    })
}

fn get(uri: &str, jwt: Option<&str>) -> Request<Body> {
    let mut request = Request::get(uri);
    if let Some(jwt) = jwt {
        request = request.header(header::AUTHORIZATION, format!("Bearer {jwt}"));
    }
    request.body(Body::empty()).unwrap()
}

async fn read_json(response: axum::response::Response) -> Value {
    let body = response.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&body).unwrap()
}

#[tokio::test]
async fn non_admins_never_see_admin_data() {
    let app = router();
    for route in ROUTES {
        let anonymous = app.clone().oneshot(get(route, None)).await.unwrap();
        assert_eq!(
            anonymous.status(),
            StatusCode::UNAUTHORIZED,
            "{route} anonymous"
        );

        let outsider = app
            .clone()
            .oneshot(get(route, Some(OUTSIDER_JWT)))
            .await
            .unwrap();
        assert_eq!(outsider.status(), StatusCode::FORBIDDEN, "{route} outsider");
        let body = read_json(outsider).await;
        assert!(
            body.get("users").is_none()
                && body.get("usage").is_none()
                && body.get("subscriptions").is_none()
        );
    }
}

#[tokio::test]
async fn admins_read_every_section() {
    let app = router();

    let users = read_json(
        app.clone()
            .oneshot(get(ROUTES[0], Some(ADMIN_JWT)))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(users["users"][0]["email"], "ada@example.com");
    assert_eq!(users["users"][0]["quota"]["ai_chat_messages"], 7);
    assert_eq!(users["users"][0]["quota"]["max_ai_chat_messages"], 10);

    let usage = read_json(
        app.clone()
            .oneshot(get(ROUTES[1], Some(ADMIN_JWT)))
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(usage["days"], 7);
    assert_eq!(usage["usage"][0]["costUsd"], 0.25);

    let subs = read_json(app.oneshot(get(ROUTES[2], Some(ADMIN_JWT))).await.unwrap()).await;
    assert_eq!(subs["subscriptions"][0]["status"], "ACTIVE");
}
