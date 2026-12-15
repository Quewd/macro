//! Caddy `forward_auth` target: answers 200 only for a genuine, unexpired file link.

use axum::{Router, extract::State, http::{HeaderMap, StatusCode}, routing::any};
use file_link_verifier::{Config, Verdict, check};
use std::{sync::Arc, time::SystemTime};

async fn verify(State(cfg): State<Arc<Config>>, headers: HeaderMap) -> (StatusCode, [(&'static str, &'static str); 1]) {
    let text = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
    match check(&cfg, text("x-forwarded-method"), text("x-forwarded-uri"), &headers, SystemTime::now()) {
        Verdict::Allow => (StatusCode::OK, [("x-link-check", "ok")]),
        Verdict::Deny(reason) => {
            tracing::info!(reason = reason.as_str(), "file link refused");
            (StatusCode::FORBIDDEN, [("x-link-check", reason.as_str())])
        }
    }
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().with_target(false).init();
    let cfg = Arc::new(Config::from_env().unwrap_or_else(|e| panic!("{e}")));
    let listen = std::env::var("FLV_LISTEN").unwrap_or_else(|_| "0.0.0.0:8099".into());
    let app = Router::new()
        .route("/healthz", any(|| async { "ok" }))
        .fallback(any(verify))
        .with_state(cfg);
    let listener = tokio::net::TcpListener::bind(&listen).await.expect("bind");
    tracing::info!(%listen, "file-link-verifier up");
    axum::serve(listener, app).await.expect("serve");
}
