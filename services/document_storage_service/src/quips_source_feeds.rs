//! Brings source-feed posts into Quips once a minute, while the switch
//! `ENABLE_QUIPS_SOURCE_FEEDS` is `true`.

use std::time::Duration;

use quips::{
    domain::sources::SourceFeeder, outbound::http_source_client::HttpSourceClient,
    outbound::pg_source_store::PgSourceStore,
};
use tokio::time::MissedTickBehavior;
use tokio_util::sync::CancellationToken;
use tracing::Instrument;

const ROUND_INTERVAL: Duration = Duration::from_secs(60);

/// Run rounds until the service begins shutdown. A failed round is logged and
/// the next one runs as usual.
pub(crate) async fn run(
    feeder: SourceFeeder<PgSourceStore, HttpSourceClient>,
    cancellation: CancellationToken,
) {
    let mut tick = tokio::time::interval(ROUND_INTERVAL);
    tick.set_missed_tick_behavior(MissedTickBehavior::Skip);
    loop {
        tokio::select! {
            biased;
            _ = cancellation.cancelled() => return,
            _ = tick.tick() => {}
        }
        let span = tracing::info_span!(
            "quips.source_feeds_round",
            read = tracing::field::Empty,
            failed = tracing::field::Empty,
            added = tracing::field::Empty,
            removed = tracing::field::Empty,
        );
        let round = async {
            match feeder.round().await {
                Ok(report) => {
                    let span = tracing::Span::current();
                    span.record("read", report.read);
                    span.record("failed", report.failed);
                    span.record("added", report.added);
                    span.record("removed", report.removed);
                }
                Err(error) => tracing::warn!(error = ?error, "quips source feed round failed"),
            }
        };
        tokio::select! {
            biased;
            _ = cancellation.cancelled() => return,
            _ = round.instrument(span) => {}
        }
    }
}
