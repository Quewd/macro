use crate::{api::context::ApiContext, service::reviewer_login::ReviewerLogin};
use axum::{
    Json,
    extract::{Query, State},
};
use model::response::ErrorResponse;

#[derive(serde::Deserialize, utoipa::IntoParams)]
pub struct SignInMethodQuery {
    pub email: String,
}

/// How an address signs in.
#[derive(serde::Serialize, serde::Deserialize, utoipa::ToSchema, Debug, PartialEq)]
pub struct SignInMethod {
    /// `true` only for the store-review account, which has no password and
    /// goes straight to the emailed code. Every other address is `false`,
    /// whether or not it has an account, so this tells nothing about who
    /// has one.
    pub code_only: bool,
}

/// Whether an address signs in with the emailed code alone
#[utoipa::path(
    get,
    path = "/login/sign-in-method",
    operation_id = "sign_in_method",
    params(SignInMethodQuery),
    responses(
        (status = 200, body = SignInMethod),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all)]
pub async fn handler(
    State(ctx): State<ApiContext>,
    Query(query): Query<SignInMethodQuery>,
) -> Json<SignInMethod> {
    Json(method_for(&ctx.reviewer_login, &query.email))
}

fn method_for(reviewer: &ReviewerLogin, email: &str) -> SignInMethod {
    SignInMethod {
        code_only: reviewer.is_reviewer(&email.trim().to_lowercase()),
    }
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn only_the_reviewer_address_is_code_only() {
        let hash = "00".repeat(32);
        let reviewer = ReviewerLogin::from_values(Some("Reviewer@Example.com"), Some(&hash), None);
        assert!(method_for(&reviewer, "reviewer@example.com").code_only);
        assert!(method_for(&reviewer, " REVIEWER@example.com ").code_only);
        assert!(!method_for(&reviewer, "someone@example.com").code_only);
        assert!(!method_for(&ReviewerLogin::off(), "reviewer@example.com").code_only);
    }
}
