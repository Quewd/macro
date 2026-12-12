//! Which provider buttons the sign-in page offers.
//!
//! A provider counts as set up only when its OAuth client is a real one. Local
//! stacks give every service a stub client (the `local-` prefix, see
//! `xtask_local`) that only the stack's emulators accept; those hosted pages
//! are reachable from the stack's own machine and nowhere else, so a stub
//! never makes a provider available to sign-in pages on other hosts.

use crate::api::context::ApiContext;
use axum::{Json, extract::State};
use utoipa::ToSchema;

#[cfg(test)]
mod test;

/// The prefix that marks a stack's stub OAuth client.
const STUB_CLIENT_PREFIX: &str = "local-";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize, ToSchema)]
pub struct SignInProviders {
    /// "Continue with Google" works: a real Google OAuth client is configured.
    pub google: bool,
    /// "Continue with Microsoft" works: a real Microsoft OAuth client is configured.
    pub microsoft: bool,
}

impl SignInProviders {
    pub fn from_client_ids(google: Option<&str>, microsoft: Option<&str>) -> Self {
        Self {
            google: real_client(google),
            microsoft: real_client(microsoft),
        }
    }
}

fn real_client(client_id: Option<&str>) -> bool {
    client_id
        .map(str::trim)
        .is_some_and(|id| !id.is_empty() && !id.starts_with(STUB_CLIENT_PREFIX))
}

#[utoipa::path(
    get,
    path = "/login/sso/providers",
    operation_id = "sso_sign_in_providers",
    responses((status = 200, body = SignInProviders))
)]
pub async fn handler(State(ctx): State<ApiContext>) -> Json<SignInProviders> {
    Json(ctx.sign_in_providers)
}
