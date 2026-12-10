//! Brings a grouped consumer back into its group when it lost its partitions
//! and did not get them back.
//!
//! After a coordinator outage a member can be left out of its group: the
//! broker removes it, and it never sends a new join, so it sits in `recv`
//! receiving nothing while its group reads as empty. Rebalance callbacks tell
//! this watch when the member holds an assignment (any assignment, an empty
//! one included: a member of a group with more members than partitions is
//! healthy). They run only while the consumer is polled, which is why `recv`
//! wakes every [`Timings::check_every`]. One left without an assignment for
//! [`Timings::rejoin_after`] subscribes again, which makes librdkafka leave and join
//! the group afresh. Only consumers subscribed through
//! `KafkaEventConsumer::subscribe` are watched.

use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Counter of watched consumers made to rejoin their group, tagged
/// `messaging.consumer.group.name`.
pub(crate) const REJOINS: &str = "kafka.consumer.rejoins";

/// How long a member may go without partitions, and how often it checks.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Timings {
    /// How long a subscribed member may go without an assignment before it
    /// rejoins.
    pub(crate) rejoin_after: Duration,
    /// How often a waiting `recv` checks the watch. Each check also polls the
    /// consumer queue afresh, so a rebalance event that arrived without
    /// waking the waiting receive is still served.
    pub(crate) check_every: Duration,
}

impl Timings {
    /// An eager rebalance can wait up to `max.poll.interval.ms` (librdkafka
    /// default 300 s, which this crate keeps) for a slow member, and healthy
    /// members hold nothing meanwhile, so the wait is past that.
    pub(crate) const PRODUCTION: Self = Self {
        rejoin_after: Duration::from_secs(330),
        check_every: Duration::from_secs(5),
    };
}

impl Default for Timings {
    fn default() -> Self {
        Self::PRODUCTION
    }
}

/// What the member should do now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Verdict {
    /// In the group, not subscribed, or still within its grace period.
    Wait,
    /// Out of the group for too long: subscribe again. Carries how long.
    Rejoin(Duration),
}

/// One consumer's membership, fed by its rebalance callbacks.
#[derive(Debug, Default)]
pub(crate) struct Watch {
    pub(crate) timings: Timings,
    group: &'static str,
    topics: Vec<String>,
    /// Since when the member has had no assignment; `None` while it has one.
    unassigned_since: Option<Instant>,
    rejoins: u32,
}

impl Watch {
    /// The consumer subscribed: it has no assignment until the group gives one.
    pub(crate) fn subscribed(&mut self, group: &'static str, topics: &[&str], now: Instant) {
        self.group = group;
        self.topics = topics.iter().map(|topic| (*topic).to_owned()).collect();
        self.unassigned_since = Some(now);
    }

    /// The group assigned partitions, possibly none: the member is in it.
    pub(crate) fn assigned(&mut self) {
        self.unassigned_since = None;
    }

    /// The member's partitions were revoked or lost, or the rebalance failed.
    pub(crate) fn unassigned(&mut self, now: Instant) {
        self.unassigned_since.get_or_insert(now);
    }

    /// Whether to rejoin now. A rejoin starts a new grace period, so a group
    /// that stays unreachable is retried once per `rejoin_after`, not in a
    /// loop.
    pub(crate) fn check(&mut self, now: Instant) -> Verdict {
        let Some(since) = self.unassigned_since else {
            return Verdict::Wait;
        };
        if self.topics.is_empty() {
            return Verdict::Wait;
        }
        let out_for = now.saturating_duration_since(since);
        if out_for < self.timings.rejoin_after {
            return Verdict::Wait;
        }
        self.unassigned_since = Some(now);
        self.rejoins = self.rejoins.saturating_add(1);
        Verdict::Rejoin(out_for)
    }

    /// How many times the consumer was told to rejoin.
    #[cfg(test)]
    pub(crate) fn rejoins(&self) -> u32 {
        self.rejoins
    }

    /// The consumer's group.
    pub(crate) fn group(&self) -> &'static str {
        self.group
    }

    /// The topics the consumer subscribed to.
    pub(crate) fn topics(&self) -> &[String] {
        &self.topics
    }
}

/// [`Watch`] shared between a consumer and its rebalance callbacks.
#[derive(Debug, Default)]
pub(crate) struct Membership(Mutex<Watch>);

impl Membership {
    /// Runs `f` on the watch. The watch holds plain values, so a panic in
    /// another holder cannot leave it half-written: a poisoned lock is used.
    pub(crate) fn with<T>(&self, f: impl FnOnce(&mut Watch) -> T) -> T {
        f(&mut self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner))
    }
}

#[cfg(test)]
mod test;
