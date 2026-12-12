//! [`GithubAccountLink`] over the authentication service, which owns the
//! GitHub account link.

use super::{GithubAccountLink, LinkToken};
use crate::domain::models::Availability;
use crate::domain::ports::{AvailabilityReader, DirectApps};
use crate::outbound::native::models::MacroUserIdStr;
use authentication_service_client::AuthServiceClient;
use authentication_service_client::github_access_token::GithubLink;
use rootcause::Report;
use std::sync::Arc;
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[cfg(test)]
mod test;

/// Reads the link from the authentication service on every call, so linking
/// or unlinking GitHub shows up on the next read.
pub(crate) struct AuthServiceGithubLink {
    client: AuthServiceClient,
}

impl AuthServiceGithubLink {
    /// Read and unlink through `client`.
    pub(crate) fn new(client: AuthServiceClient) -> Self {
        Self { client }
    }
}

#[async_trait::async_trait]
impl GithubAccountLink for AuthServiceGithubLink {
    #[tracing::instrument(skip_all, err)]
    async fn token(&self, user: &MacroUserIdStr<'static>) -> Result<LinkToken, Report> {
        Ok(match self.client.get_github_link(user.as_ref()).await? {
            GithubLink::Linked(token) => LinkToken::Working(token.access_token),
            GithubLink::ReauthenticationRequired => LinkToken::NeedsReauth,
            GithubLink::NotLinked => LinkToken::NotLinked,
        })
    }

    #[tracing::instrument(skip_all, err)]
    async fn unlink(&self, user: &MacroUserIdStr<'static>) -> Result<(), Report> {
        Ok(self.client.delete_github_link(user.as_ref()).await?)
    }
}

/// How long an answer about GitHub is kept. The tools page asks on every
/// visit; setting up the OAuth app shows up within this.
const GITHUB_ANSWER_TTL: Duration = Duration::from_secs(60);

/// What this deployment can connect: catalog apps as composed, GitHub as the
/// authentication service, which holds the GitHub OAuth app, says, and the
/// apps that connect to their vendor directly as `direct` lists them.
pub(crate) struct DeploymentAvailability {
    apps: bool,
    client: AuthServiceClient,
    direct: Arc<dyn DirectApps>,
    github: Mutex<Option<(Instant, bool)>>,
}

impl DeploymentAvailability {
    /// Catalog apps as `apps`; GitHub asked of `client`; direct apps from
    /// `direct`.
    pub(crate) fn new(apps: bool, client: AuthServiceClient, direct: Arc<dyn DirectApps>) -> Self {
        Self {
            apps,
            client,
            direct,
            github: Mutex::new(None),
        }
    }

    async fn direct_apps(&self) -> Vec<crate::domain::models::ConnectorId> {
        self.direct.direct_apps().await.unwrap_or_else(|error| {
            tracing::warn!(error = ?error, "could not read the apps that connect directly; offering none");
            Vec::new()
        })
    }

    fn kept_github(&self) -> Option<bool> {
        let kept = *self.github.lock().ok()?;
        kept.filter(|(at, _)| at.elapsed() < GITHUB_ANSWER_TTL)
            .map(|(_, available)| available)
    }

    async fn github(&self) -> bool {
        if let Some(available) = self.kept_github() {
            return available;
        }
        match self.client.github_link_available().await {
            Ok(available) => {
                if let Ok(mut kept) = self.github.lock() {
                    *kept = Some((Instant::now(), available));
                }
                available
            }
            Err(error) => {
                tracing::warn!(error=?error, "could not ask whether GitHub can be linked; not offering it");
                false
            }
        }
    }
}

#[async_trait::async_trait]
impl AvailabilityReader for DeploymentAvailability {
    async fn availability(&self) -> Availability {
        let (github, direct_apps) = futures::join!(self.github(), self.direct_apps());
        Availability {
            apps: self.apps,
            github,
            direct_apps,
        }
    }
}
