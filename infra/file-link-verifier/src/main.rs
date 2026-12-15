//! Caddy `forward_auth` target: answers 200 only for a genuine, unexpired file link.
//!
//! Refusals are counted, not logged one by one: a flood of bad links must not fill the disk.
//! Once a minute, if anything was refused, one line says how many of each reason (words only).

use axum::{Router, extract::State, http::{HeaderMap, StatusCode}, routing::any};
use file_link_verifier::{Config, Reason, Verdict, check, request_parts};
use std::{
    sync::{Arc, atomic::{AtomicU64, Ordering}},
    time::{Duration, SystemTime},
};

static REFUSED: [AtomicU64; Reason::ALL.len()] = [const { AtomicU64::new(0) }; Reason::ALL.len()];

async fn verify(State(cfg): State<Arc<Config>>, headers: HeaderMap) -> StatusCode {
    let (method, uri) = request_parts(&headers);
    match check(&cfg, method, uri, &headers, SystemTime::now()) {
        Verdict::Allow => StatusCode::OK,
        Verdict::Deny(reason) => {
            REFUSED[reason.index()].fetch_add(1, Ordering::Relaxed);
            StatusCode::FORBIDDEN
        }
    }
}

/// `reason=count` for every reason refused since the last call, or `None` if nothing was.
fn take_summary() -> Option<String> {
    let parts: Vec<String> = Reason::ALL
        .iter()
        .filter_map(|r| {
            let n = REFUSED[r.index()].swap(0, Ordering::Relaxed);
            (n > 0).then(|| format!("{}={n}", r.as_str()))
        })
        .collect();
    (!parts.is_empty()).then(|| parts.join(" "))
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().with_target(false).init();
    let cfg = Arc::new(Config::from_env().unwrap_or_else(|e| panic!("{e}")));
    let listen = std::env::var("FLV_LISTEN").unwrap_or_else(|_| "0.0.0.0:8099".into());
    tokio::spawn(async {
        let mut tick = tokio::time::interval(Duration::from_secs(60));
        tick.tick().await;
        loop {
            tick.tick().await;
            if let Some(summary) = take_summary() {
                tracing::info!(refused_last_minute = %summary, "file links refused");
            }
        }
    });
    let app = Router::new()
        .route("/healthz", any(|| async { "ok" }))
        .fallback(any(verify))
        .with_state(cfg);
    let listener = tokio::net::TcpListener::bind(&listen).await.expect("bind");
    tracing::info!(%listen, "file-link-verifier up");
    axum::serve(listener, app).await.expect("serve");
}
