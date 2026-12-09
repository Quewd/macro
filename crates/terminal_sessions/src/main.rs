//! `quewd-session-bridge`: serves this Mac's Claude Code and Codex sessions,
//! and Hermes conversations, to the Quewd app, read-only, on 127.0.0.1 only.

use std::net::{Ipv4Addr, SocketAddr};

use std::sync::Arc;

use terminal_sessions::hermes::Hermes;
use terminal_sessions::http::{DEFAULT_PORT, router};

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let home = std::env::home_dir().ok_or_else(|| std::io::Error::other("no home directory"))?;
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, DEFAULT_PORT));
    let listener = tokio::net::TcpListener::bind(address).await?;
    eprintln!("quewd-session-bridge: reading sessions on http://{address}");
    let hermes = Arc::new(Hermes::local(home.clone()));
    axum::serve(listener, router(home, hermes))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
}
