//! When and where to reload a page whose renderer died or that was left on an
//! error page. Standard library only, so `rustc --test policy.rs` runs it.

use std::time::{Duration, Instant};

/// The first retry, doubling per failure up to [`MAX_DELAY`].
pub const FIRST_DELAY: Duration = Duration::from_millis(500);
/// The longest wait between retries while the page stays broken.
pub const MAX_DELAY: Duration = Duration::from_secs(30);
/// A failure this long after the last one starts the backoff over.
pub const CALM: Duration = Duration::from_secs(60);
/// A page that stayed up this long after loading was healthy: its next failure
/// starts the backoff over. A page that dies sooner keeps backing off, so a
/// crash loop never reloads faster than the backoff allows.
pub const STABLE: Duration = Duration::from_secs(10);

/// The wait before retry number `attempt` (counting from 0).
pub fn backoff(attempt: u32) -> Duration {
    FIRST_DELAY
        .saturating_mul(1u32 << attempt.min(16))
        .min(MAX_DELAY)
}

/// Chromium's own page for a navigation that failed (server down, no network).
pub fn is_error_page(url: &str) -> bool {
    url.starts_with("chrome-error:")
}

/// A scheduled reload: how long to wait, and the number to show when due.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Waiting {
    pub delay: Duration,
    pub ticket: u64,
}

/// One webview's recovery: the page to go back to and the backoff state.
#[derive(Debug, Default)]
pub struct Recovery {
    attempts: u32,
    last_failure: Option<Instant>,
    last_loaded: Option<Instant>,
    /// The reload that is waiting, by number; a page that came back or a newer
    /// failure makes an older timer's number stale.
    pending: Option<u64>,
    tickets: u64,
    last_good: Option<String>,
}

impl Recovery {
    /// A page of the app finished loading: the place to return to. A reload
    /// still waiting is off, so it cannot interrupt the page that came back.
    pub fn loaded(&mut self, url: &str, now: Instant) {
        if !is_error_page(url) {
            self.last_good = Some(url.to_owned());
            self.last_loaded = Some(now);
            self.pending = None;
        }
    }

    /// A page failed to load: the address to try again.
    pub fn return_to(&mut self, url: &str) {
        self.last_good = Some(url.to_owned());
    }

    /// The renderer died or the page is broken. Returns how long to wait
    /// before reloading, or `None` when a reload is already scheduled.
    pub fn failed(&mut self, now: Instant) -> Option<Waiting> {
        if self.pending.is_some() {
            return None;
        }
        let calm = self
            .last_failure
            .is_some_and(|last| now.saturating_duration_since(last) >= CALM);
        let stayed_up = self.last_loaded.is_some_and(|loaded| {
            self.last_failure.is_none_or(|failure| loaded > failure)
                && now.saturating_duration_since(loaded) >= STABLE
        });
        if calm || stayed_up {
            self.attempts = 0;
        }
        let delay = backoff(self.attempts);
        self.attempts = self.attempts.saturating_add(1);
        self.last_failure = Some(now);
        self.tickets += 1;
        self.pending = Some(self.tickets);
        Some(Waiting {
            delay,
            ticket: self.tickets,
        })
    }

    /// The reload numbered `ticket` is due. False when it is no longer wanted.
    pub fn due(&mut self, ticket: u64) -> bool {
        let wanted = self.pending == Some(ticket);
        if wanted {
            self.pending = None;
        }
        wanted
    }

    /// Where to load (`None`: reload in place).
    pub fn last_good(&self) -> Option<&str> {
        self.last_good.as_deref()
    }

    /// How many reloads this run of failures has scheduled.
    pub fn attempts(&self) -> u32 {
        self.attempts
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOME: &str = "http://localhost:3005/app#/home";

    #[test]
    fn backs_off_from_half_a_second_to_thirty() {
        let waits: Vec<_> = (0..9).map(|n| backoff(n).as_millis()).collect();
        assert_eq!(
            waits,
            [
                500, 1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000
            ]
        );
        assert_eq!(backoff(u32::MAX), MAX_DELAY);
    }

    #[test]
    fn reloads_the_last_good_page_after_a_crash() {
        let mut recovery = Recovery::default();
        recovery.loaded(HOME, Instant::now());
        let now = Instant::now();
        let waiting = recovery.failed(now).unwrap();
        assert_eq!(waiting.delay, FIRST_DELAY);
        assert!(recovery.due(waiting.ticket));
        assert_eq!(recovery.last_good(), Some(HOME));
    }

    #[test]
    fn never_returns_to_an_error_page() {
        let mut recovery = Recovery::default();
        recovery.loaded(HOME, Instant::now());
        recovery.loaded("chrome-error://chromewebdata/", Instant::now());
        recovery.failed(Instant::now());
        assert_eq!(recovery.last_good(), Some(HOME));
    }

    #[test]
    fn reloads_in_place_before_any_page_loaded() {
        let mut recovery = Recovery::default();
        recovery.failed(Instant::now());
        assert_eq!(recovery.last_good(), None);
    }

    #[test]
    fn keeps_one_reload_scheduled_at_a_time() {
        let mut recovery = Recovery::default();
        let now = Instant::now();
        let waiting = recovery.failed(now).unwrap();
        assert_eq!(recovery.failed(now), None);
        assert!(recovery.due(waiting.ticket));
        assert!(recovery.failed(now).is_some());
    }

    #[test]
    fn waits_longer_while_the_page_stays_broken() {
        let mut recovery = Recovery::default();
        let start = Instant::now();
        let mut waits = Vec::new();
        for n in 0..4 {
            let waiting = recovery.failed(start + Duration::from_secs(n)).unwrap();
            waits.push(waiting.delay);
            recovery.due(waiting.ticket);
        }
        assert_eq!(waits, [backoff(0), backoff(1), backoff(2), backoff(3)]);
        assert_eq!(recovery.attempts(), 4);
    }

    #[test]
    fn starts_over_after_a_calm_minute() {
        let mut recovery = Recovery::default();
        let start = Instant::now();
        for n in 0..3 {
            let waiting = recovery.failed(start + Duration::from_secs(n)).unwrap();
            recovery.due(waiting.ticket);
        }
        assert_eq!(
            recovery
                .failed(start + Duration::from_secs(2) + CALM)
                .unwrap()
                .delay,
            FIRST_DELAY
        );
    }

    #[test]
    fn starts_over_when_the_page_stayed_up_after_its_reload() {
        let mut recovery = Recovery::default();
        let start = Instant::now();
        let waiting = recovery.failed(start).unwrap();
        recovery.due(waiting.ticket);
        recovery.loaded(HOME, start + Duration::from_secs(1));
        assert_eq!(
            recovery
                .failed(start + Duration::from_secs(1) + STABLE)
                .unwrap()
                .delay,
            FIRST_DELAY
        );
    }

    #[test]
    fn keeps_backing_off_when_the_page_dies_right_after_loading() {
        let mut recovery = Recovery::default();
        let start = Instant::now();
        let mut waits = Vec::new();
        for n in 0..4 {
            let at = start + Duration::from_secs(2 * n);
            let waiting = recovery.failed(at).unwrap();
            waits.push(waiting.delay);
            recovery.due(waiting.ticket);
            recovery.loaded(HOME, at + Duration::from_secs(1));
        }
        assert_eq!(waits, [backoff(0), backoff(1), backoff(2), backoff(3)]);
    }

    #[test]
    fn a_page_that_came_back_cancels_the_waiting_reload() {
        let mut recovery = Recovery::default();
        let start = Instant::now();
        let waiting = recovery.failed(start).unwrap();
        recovery.loaded(HOME, start + Duration::from_millis(100));
        assert!(!recovery.due(waiting.ticket));
        // The next failure schedules its own reload, and the old timer still
        // has no say.
        let next = recovery.failed(start + Duration::from_secs(1)).unwrap();
        assert!(!recovery.due(waiting.ticket));
        assert!(recovery.due(next.ticket));
    }

    #[test]
    fn a_failed_address_is_remembered_without_counting_as_loaded() {
        let mut recovery = Recovery::default();
        let waiting = recovery.failed(Instant::now()).unwrap();
        recovery.return_to(HOME);
        assert!(recovery.due(waiting.ticket));
        assert_eq!(recovery.last_good(), Some(HOME));
    }

    #[test]
    fn spots_chromium_error_pages() {
        assert!(is_error_page("chrome-error://chromewebdata/"));
        assert!(!is_error_page(HOME));
        assert!(!is_error_page("tauri://localhost/app"));
    }
}
