use axum::{Json, extract::State};
use github::domain::ports::GithubLinkService;
use quewd_authorization::{InternalOnly, QuewdAuthorizationExtractor};

use crate::api::context::{ApiContext, AuthorizationService};

/// Whether users of this deployment can link GitHub.
#[derive(serde::Serialize, serde::Deserialize, Debug)]
pub struct GithubLinkAvailable {
    /// A real GitHub OAuth app is configured and FusionAuth has its
    /// identity provider, so a link can finish.
    pub available: bool,
}

/// Whether linking GitHub can work here: real OAuth app credentials and the
/// `github` identity provider in FusionAuth. A failed lookup reads as
/// unavailable; callers show GitHub as not set up rather than a link that
/// cannot finish.
#[tracing::instrument(skip_all)]
pub async fn handler(
    State(ctx): State<ApiContext>,
    _internal_authorization: QuewdAuthorizationExtractor<AuthorizationService, InternalOnly>,
) -> Json<GithubLinkAvailable> {
    let available = ctx.github_link_service.link_configured()
        && ctx
            .auth_client
            .get_identity_provider_id_by_name("github")
            .await
            .inspect_err(|error| {
                tracing::info!(error=?error, "no github identity provider; linking is unavailable");
            })
            .is_ok();
    Json(GithubLinkAvailable { available })
}
