//! The one reader of the Quewd Connect rollout flag.
//!
//! This is the only Rust file that names the flag. Every answer goes through
//! one per-user cache, held by the one [`CachedQuewdConnectEnabledFlag`] each process
//! builds in `composition`; a failed read is an error, which the resolver
//! counts as off (rule 9).

use crate::domain::ports::QuewdConnectEnabledFlagReader;
use feature_flags::FeatureFlags;
use quewd_user_id::user_id::QuewdUserIdStr;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[cfg(test)]
mod test;

/// The PostHog flag that puts a user on Quewd Connect. The web reads the
/// same key.
const QUEWD_CONNECT_ENABLED_FLAG_KEY: &str = "macro-connect";

/// How long one user's answer is reused: every resolution asks.
const CACHE_TTL: Duration = Duration::from_secs(60);

/// The `macro-connect` flag, read through a per-user cache.
pub(crate) struct CachedQuewdConnectEnabledFlag<F> {
    /// `None` in a deployment without a flag provider: nobody is flagged.
    flags: Option<F>,
    /// Each user's last successful answer and when it was read. Failed reads
    /// are not cached, so the next resolution tries again.
    cache: Mutex<HashMap<QuewdUserIdStr<'static>, (bool, Instant)>>,
}

impl<F: FeatureFlags + 'static> CachedQuewdConnectEnabledFlag<F> {
    /// Read the flag from `flags`, or answer off for everyone without one.
    pub(crate) fn new(flags: Option<F>) -> Self {
        Self {
            flags,
            cache: Mutex::default(),
        }
    }

    fn cached(&self, user: &QuewdUserIdStr<'static>) -> Option<bool> {
        let cache = self.cache.lock().ok()?;
        let (on, read_at) = cache.get(user)?;

        (read_at.elapsed() < CACHE_TTL).then_some(*on)
    }

    fn remember(&self, user: &QuewdUserIdStr<'static>, on: bool) {
        let Ok(mut cache) = self.cache.lock() else {
            return;
        };

        cache.retain(|_, (_, read_at)| read_at.elapsed() < CACHE_TTL);
        cache.insert(user.clone(), (on, Instant::now()));
    }
}

impl<F: FeatureFlags + 'static> QuewdConnectEnabledFlagReader for CachedQuewdConnectEnabledFlag<F> {
    async fn read(&self, user: &QuewdUserIdStr<'static>) -> Result<bool, rootcause::Report> {
        let Some(flags) = &self.flags else {
            return Ok(false);
        };
        if let Some(on) = self.cached(user) {
            return Ok(on);
        }

        let on = flags
            .load(user)
            .await?
            .is_enabled(QUEWD_CONNECT_ENABLED_FLAG_KEY);
        self.remember(user, on);

        Ok(on)
    }
}
