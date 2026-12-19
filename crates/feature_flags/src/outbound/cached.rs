//! A per-user cache in front of another flag loader.
//!
//! A remote loader costs a network round trip on every load, and a turn of
//! the agent loads flags before it may call its model. This keeps each user's
//! last snapshot for [`FRESH_FOR`] and, so that an unreachable or refusing
//! provider does not cost its full round trip on every turn, each failure for
//! [`FAILED_FOR`]. A cached failure is still a failure: callers keep their own
//! fallback policy for it.

use crate::{FeatureFlags, FlagSnapshot};
use quewd_user_id::user_id::QuewdUserIdStr;
use rootcause::Report;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, PoisonError},
    time::Duration,
};
use tokio::time::Instant;

#[cfg(test)]
mod test;

/// How long a successful load is reused: a flag change reaches a user within this.
pub const FRESH_FOR: Duration = Duration::from_secs(60);
/// How long a failed load is answered as failed without asking again.
pub const FAILED_FOR: Duration = Duration::from_secs(30);

enum Entry {
    Loaded(FlagSnapshot, Instant),
    Failed(Instant),
}

impl Entry {
    fn live(&self) -> bool {
        match self {
            Self::Loaded(_, at) => at.elapsed() < FRESH_FOR,
            Self::Failed(at) => at.elapsed() < FAILED_FOR,
        }
    }
}

/// Loads through `F` at most once per user per [`FRESH_FOR`] (or
/// [`FAILED_FOR`] after a failure). Clones share one cache.
pub struct CachedFeatureFlags<F> {
    inner: Arc<F>,
    entries: Arc<Mutex<HashMap<String, Entry>>>,
}

impl<F> Clone for CachedFeatureFlags<F> {
    fn clone(&self) -> Self {
        Self {
            inner: Arc::clone(&self.inner),
            entries: Arc::clone(&self.entries),
        }
    }
}

impl<F: FeatureFlags> CachedFeatureFlags<F> {
    /// Cache loads from `inner`.
    pub fn new(inner: F) -> Self {
        Self {
            inner: Arc::new(inner),
            entries: Arc::default(),
        }
    }

    fn remember(&self, user: String, entry: Entry) {
        let mut entries = self.entries.lock().unwrap_or_else(PoisonError::into_inner);
        entries.retain(|_, entry| entry.live());
        entries.insert(user, entry);
    }
}

impl<F: FeatureFlags> FeatureFlags for CachedFeatureFlags<F> {
    async fn load(&self, user_id: &QuewdUserIdStr<'_>) -> Result<FlagSnapshot, Report> {
        let user = user_id.as_ref().to_owned();
        let cached = {
            let entries = self.entries.lock().unwrap_or_else(PoisonError::into_inner);
            match entries.get(&user) {
                Some(entry) if entry.live() => Some(match entry {
                    Entry::Loaded(snapshot, _) => Ok(snapshot.clone()),
                    Entry::Failed(_) => Err(()),
                }),
                _ => None,
            }
        };
        match cached {
            Some(Ok(snapshot)) => return Ok(snapshot),
            Some(Err(())) => {
                return Err(rootcause::report!(
                    "feature flags failed to load recently; not asking again yet"
                ));
            }
            None => {}
        }
        match self.inner.load(user_id).await {
            Ok(snapshot) => {
                self.remember(user, Entry::Loaded(snapshot.clone(), Instant::now()));
                Ok(snapshot)
            }
            Err(error) => {
                self.remember(user, Entry::Failed(Instant::now()));
                Err(error)
            }
        }
    }
}
