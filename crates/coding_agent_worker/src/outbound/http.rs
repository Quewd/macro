//! The one HTTP client the daemon's service calls go through.

use std::time::Duration;

#[cfg(test)]
mod test;

/// Keeps a long-lived stream (the agent-trigger events) from sitting on a dead
/// socket after the network changes.
const TCP_KEEPALIVE: Duration = Duration::from_secs(15);

/// A client that opens a fresh connection for every call.
///
/// The calls are a few a minute, so a new connection costs little. A pooled
/// connection that went stale in a network blip is the alternative: the call
/// on it waits for its whole timeout, and the daemon looks dead until it ends.
/// Every call already carries its own timeout, which covers connecting too.
/// DNS is read from the system resolver on each lookup, so a VPN or network
/// change is followed without a restart.
pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .pool_max_idle_per_host(0)
        .tcp_keepalive(TCP_KEEPALIVE)
        .no_hickory_dns()
        .build()
        .unwrap_or_default()
}
