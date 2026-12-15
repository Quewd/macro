//! Keeps media search from ever slowing or failing the text search it runs
//! beside: a time limit on every run and, after a failure, a cooldown during
//! which runs are skipped without starting.
use std::{
    future::Future,
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, Instant},
};

/// A time limit plus a cooldown after a failed or timed-out run.
pub struct InSearchGuard {
    timeout: Duration,
    cooldown: Duration,
    clock: Instant,
    cooling_until_ms: AtomicU64,
}

impl InSearchGuard {
    /// A guard that gives a run `timeout` and then skips runs for `cooldown`.
    pub fn new(timeout: Duration, cooldown: Duration) -> Self {
        Self {
            timeout,
            cooldown,
            clock: Instant::now(),
            cooling_until_ms: AtomicU64::new(0),
        }
    }

    fn now_ms(&self) -> u64 {
        u64::try_from(self.clock.elapsed().as_millis())
            .unwrap_or(u64::MAX)
            .max(1)
    }

    /// Whether runs are being skipped.
    pub fn cooling_down(&self) -> bool {
        self.now_ms() < self.cooling_until_ms.load(Ordering::Relaxed)
    }

    /// Runs `work` for at most the time limit. `None` when it was skipped,
    /// failed or ran out of time; a failure or time-out starts the cooldown.
    pub async fn run<T, E: std::fmt::Display>(
        &self,
        work: impl Future<Output = Result<T, E>>,
    ) -> Option<T> {
        if self.cooling_down() {
            return None;
        }
        match tokio::time::timeout(self.timeout, work).await {
            Ok(Ok(value)) => Some(value),
            Ok(Err(error)) => {
                tracing::warn!(%error, "media search failed; searching without it for a while");
                self.start_cooldown();
                None
            }
            Err(_) => {
                tracing::warn!("media search timed out; searching without it for a while");
                self.start_cooldown();
                None
            }
        }
    }

    fn start_cooldown(&self) {
        let until = self
            .now_ms()
            .saturating_add(u64::try_from(self.cooldown.as_millis()).unwrap_or(u64::MAX));
        self.cooling_until_ms.store(until, Ordering::Relaxed);
    }
}

/// How long the text search's answer waits for media once the text is ready.
pub const GRACE: Duration = Duration::from_millis(150);

/// The result of a spawned media search if it is ready within `grace`;
/// otherwise nothing, and the search carries on unseen (its guard still sees
/// its outcome). Text results are never held for media past `grace`.
pub async fn ready_within<T: Default>(task: tokio::task::JoinHandle<T>, grace: Duration) -> T {
    match tokio::time::timeout(grace, task).await {
        Ok(Ok(value)) => value,
        _ => T::default(),
    }
}
