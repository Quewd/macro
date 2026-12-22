use axum::{
    Router,
    routing::{delete, get, patch, post, put},
};
use tower_cookies::CookieManagerLayer;

use crate::api::{ApiContext, context::EntityAccessServiceType};

// needs to be public in api crate for swagger
pub(in crate::api) mod agent_setup;
pub(in crate::api) mod delete_user;
pub(in crate::api) mod get_legacy_user_permissions;
pub(in crate::api) mod get_name;
pub(in crate::api) mod get_user_info;
pub(in crate::api) mod get_user_link_exists;
pub(in crate::api) mod get_user_organization;
pub(in crate::api) mod get_user_quota;
pub(in crate::api) mod orders;
pub(in crate::api) mod password;
pub(in crate::api) mod patch_ai_consent;
pub(in crate::api) mod patch_tutorial;
pub(in crate::api) mod patch_user_group;
pub(in crate::api) mod patch_user_onboarding;
pub(in crate::api) mod paypal;
pub(in crate::api) mod post_get_names;
pub(in crate::api) mod post_get_names_with_email;
pub(in crate::api) mod post_profile_pictures;
pub(in crate::api) mod profile_picture_change;
pub(in crate::api) mod put_name;
pub(in crate::api) mod put_profile_picture;
pub(in crate::api) mod put_profile_picture_file;
pub(in crate::api) mod stripe;
pub(in crate::api) mod teleprompter;

pub fn router(state: ApiContext) -> Router<ApiContext> {
    Router::new().merge(router_with_auth(state))
}

fn router_with_auth(state: ApiContext) -> Router<ApiContext> {
    // Setup returns the agent account's lasting API key: people only.
    let people_only = axum::middleware::from_fn_with_state(
        state.authorization_state.clone(),
        super::middleware::refuse_program_agent_setup::handler,
    );
    Router::new()
        .route("/me", get(get_user_info::handler))
        .route("/me", delete(delete_user::handler))
        .route("/profile_pictures", post(post_profile_pictures::handler))
        .route("/profile_picture", put(put_profile_picture::handler))
        .route(
            "/profile_picture/file",
            post(put_profile_picture_file::create_upload_handler)
                .put(put_profile_picture_file::handler),
        )
        .route(
            "/agent_setup",
            post(agent_setup::handler).layer(people_only),
        )
        .route(
            "/password",
            get(password::status_handler).put(password::put_handler),
        )
        .route("/name", put(put_name::handler))
        .route("/name", get(get_name::handler))
        .route("/get_names", post(post_get_names::handler_external))
        .route(
            "/get_names_with_email",
            post(post_get_names_with_email::handler),
        )
        .route("/link_exists", get(get_user_link_exists::handler))
        .route("/tutorial", patch(patch_tutorial::handler))
        .route("/ai_consent", patch(patch_ai_consent::handler))
        .route("/quota", get(get_user_quota::handler))
        .route(
            "/stripe/trial_eligibility",
            get(stripe::trial_eligibility::trial_eligibility),
        )
        .route(
            "/stripe/checkoutv2",
            post(
                stripe::create_checkout_session_v2::create_checkout_session::<
                    EntityAccessServiceType,
                >,
            ),
        )
        .route(
            "/stripe/portal",
            post(stripe::create_portal_session::create_portal_session),
        )
        .route(
            "/stripe/plan",
            post(stripe::change_plan::change_plan)
                .get(stripe::subscription_status::subscription_status),
        )
        .route("/paypal/sync", post(paypal::sync))
        .route("/paypal/cancel", post(paypal::cancel))
        .route("/paypal/seats", post(paypal::seats))
        .route("/orders", get(orders::list).post(orders::checkout))
        .route("/orders/quote", get(orders::quote))
        .route("/orders/{id}", get(orders::get))
        .route("/orders/{id}/pay", post(orders::pay))
        .route("/orders/{id}/resume", post(orders::resume))
        .route("/orders/{id}/messages", post(orders::message))
        .route("/orders/{id}/deliveries", post(orders::deliver))
        .route("/orders/{id}/revisions", post(orders::revision))
        .route("/orders/{id}/accept", post(orders::accept))
        .route("/orders/{id}/cancel", post(orders::cancel))
        .route("/orders/{id}/requirements", post(orders::requirements))
        .route("/orders/{id}/remind", post(orders::remind))
        .route(
            "/orders/{id}/requirements/skip",
            post(orders::skip_requirements),
        )
        .route("/orders/{id}/task", post(orders::task))
        .route("/orders/{id}/extension", post(orders::request_extension))
        .route(
            "/orders/{id}/extension/accept",
            post(orders::accept_extension),
        )
        .route(
            "/orders/{id}/extension/decline",
            post(orders::decline_extension),
        )
        .route("/teleprompter/scripts", get(teleprompter::scripts))
        .route(
            "/legacy_user_permissions",
            get(get_legacy_user_permissions::handler),
        )
        .route("/organization", get(get_user_organization::handler))
        .route("/group", patch(patch_user_group::handler))
        .route("/onboarding", patch(patch_user_onboarding::handler))
        .layer(CookieManagerLayer::new())
}
