use axum::{
    Router,
    routing::{get, post},
};
use tower::ServiceBuilder;
use tower_cookies::CookieManagerLayer;

use crate::api::ApiContext;

use super::middleware;

// needs to be public in api crate for swagger
pub(in crate::api) mod apple;
pub(in crate::api) mod password;
pub(in crate::api) mod passwordless;
pub(crate) mod providers;
pub(in crate::api) mod sign_in_method;
pub(in crate::api) mod sso;

pub fn router(state: ApiContext) -> Router<ApiContext> {
    Router::new()
        .route(
            "/passwordless",
            post(passwordless::handler).layer(
                ServiceBuilder::new()
                    .layer(axum::middleware::from_fn_with_state(
                        state.authorization_state.clone(),
                        middleware::refuse_program_sign_in::handler,
                    ))
                    .layer(axum::middleware::from_fn_with_state(
                        state.clone(),
                        middleware::rate_limit::passwordless::handler,
                    )),
            ),
        )
        .route(
            "/password",
            post(password::handler).layer(
                ServiceBuilder::new()
                    .layer(axum::middleware::from_fn_with_state(
                        state.authorization_state.clone(),
                        middleware::refuse_program_sign_in::handler,
                    ))
                    .layer(CookieManagerLayer::new()),
            ),
        )
        .route(
            "/apple",
            post(apple::handler).layer(ServiceBuilder::new().layer(CookieManagerLayer::new())),
        )
        .route("/sign-in-method", get(sign_in_method::handler))
        .route("/sso", get(sso::handler))
        .route("/sso/providers", get(providers::handler))
}
