//! Flags a local stack turns on without asking a provider.

use crate::{FeatureFlags, FlagSnapshot, FlagValue};
use quewd_env::Environment;
use quewd_user_id::user_id::QuewdUserIdStr;
use rootcause::Report;

#[cfg(test)]
mod test;

/// A local stack has no PostHog project, so the web app turns its in-development
/// flags on there by itself. This gives the server the same answer for those
/// keys: on for everyone locally, with every other key off and no provider
/// asked. Elsewhere every load goes to the provider.
#[derive(Clone)]
pub enum LocalDefaults<F> {
    /// A local stack: the given keys on for everyone, the rest off.
    Local(FlagSnapshot),
    /// A deployment: the provider decides.
    Remote(F),
    /// A deployment whose provider decides when it answers; the given keys
    /// on, the rest off, when it fails.
    RemoteOr(F, FlagSnapshot),
}

impl<F> LocalDefaults<F> {
    /// `on` locally; `remote` elsewhere, and none without it, so the
    /// features stay off.
    pub fn new(environment: Environment, on: &[&str], remote: Option<F>) -> Option<Self> {
        match environment {
            Environment::Local => Some(Self::Local(FlagSnapshot::new(
                on.iter()
                    .map(|key| ((*key).to_owned(), FlagValue::Boolean(true))),
            ))),
            Environment::Develop | Environment::Production => remote.map(Self::Remote),
        }
    }

    /// `on` locally and wherever the provider is missing or fails to answer;
    /// elsewhere the provider decides.
    pub fn or_when_unavailable(environment: Environment, on: &[&str], remote: Option<F>) -> Self {
        let defaults = FlagSnapshot::new(
            on.iter()
                .map(|key| ((*key).to_owned(), FlagValue::Boolean(true))),
        );
        match (environment, remote) {
            (Environment::Develop | Environment::Production, Some(remote)) => {
                Self::RemoteOr(remote, defaults)
            }
            _ => Self::Local(defaults),
        }
    }
}

impl<F: FeatureFlags> FeatureFlags for LocalDefaults<F> {
    async fn load(&self, user_id: &QuewdUserIdStr<'_>) -> Result<FlagSnapshot, Report> {
        match self {
            Self::Local(snapshot) => Ok(snapshot.clone()),
            Self::Remote(remote) => remote.load(user_id).await,
            Self::RemoteOr(remote, defaults) => Ok(remote
                .load(user_id)
                .await
                .inspect_err(|error| {
                    tracing::warn!(?error, "feature flags unavailable; using the defaults");
                })
                .unwrap_or_else(|_| defaults.clone())),
        }
    }
}
