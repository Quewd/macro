//! Which provider buttons the sign-in page offers.
//!
//! A provider counts as set up only when its OAuth client is a real one and
//! the sign-in it starts is one a visitor's browser can reach. Local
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
    /// "Continue with Apple" works: Apple sign-in is configured.
    pub apple: bool,
}

impl SignInProviders {
    /// `sign_in_url` is where a provider sign-in sends the browser first
    /// (FusionAuth's public URL). A provider is offered only with a real
    /// client behind a sign-in any visitor can reach.
    pub fn new(
        sign_in_url: &str,
        google: Option<&str>,
        microsoft: Option<&str>,
        apple: Option<&str>,
    ) -> Self {
        let reachable = publicly_reachable(sign_in_url);
        Self {
            google: reachable && real_client(google),
            microsoft: reachable && real_client(microsoft),
            apple: reachable && real_client(apple),
        }
    }
}

/// An `https` address on a public host: not localhost, a loopback or private
/// address, or a bare container name.
fn publicly_reachable(url: &str) -> bool {
    let Ok(url) = url::Url::parse(url) else {
        return false;
    };
    if url.scheme() != "https" {
        return false;
    }
    match url.host() {
        Some(url::Host::Domain(host)) => {
            host != "localhost" && !host.ends_with(".localhost") && host.contains('.')
        }
        Some(url::Host::Ipv4(ip)) => {
            !(ip.is_loopback() || ip.is_private() || ip.is_link_local() || ip.is_unspecified())
        }
        Some(url::Host::Ipv6(ip)) => !(ip.is_loopback() || ip.is_unspecified()),
        None => false,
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
