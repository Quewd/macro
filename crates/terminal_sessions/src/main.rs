//! `quewd-session-bridge`: serves this Mac's Claude Code and Codex sessions,
//! and Hermes, to Quewd (the app and its agents), on 127.0.0.1 only.
//!
//! Settings: `~/.config/quewd/session-bridge.json` (see
//! [`terminal_sessions::auth::Settings`]). Without trusted users or teams the
//! bridge refuses to start.

use std::net::{Ipv4Addr, SocketAddr};
use std::sync::Arc;

use terminal_sessions::auth::{Access, Settings};
use terminal_sessions::hermes::Hermes;
use terminal_sessions::http::{DEFAULT_PORT, router};

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let home = std::env::home_dir().ok_or_else(|| std::io::Error::other("no home directory"))?;
    // `quewd-session-bridge import <export.zip | conversations.json>…`
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("import") {
        for file in &args[1..] {
            match terminal_sessions::imports::import_file(&home, std::path::Path::new(file)) {
                Ok(done) => {
                    for imported in done {
                        eprintln!(
                            "{file}: {} {:?} conversations",
                            imported.conversations, imported.source
                        );
                    }
                }
                Err(error) => eprintln!("{file}: {error}"),
            }
        }
        return Ok(());
    }
    let path = home.join(".config/quewd/session-bridge.json");
    let settings: Settings = serde_json::from_slice(&std::fs::read(&path)?)
        .map_err(|e| std::io::Error::other(format!("{}: {e}", path.display())))?;
    if settings.auth_url.is_empty()
        || (settings.allowed_users.is_empty() && settings.allowed_organizations.is_empty())
    {
        return Err(std::io::Error::other(format!(
            "{}: set authUrl and allowedUsers or allowedOrganizations",
            path.display()
        )));
    }
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, DEFAULT_PORT));
    let listener = tokio::net::TcpListener::bind(address).await?;
    eprintln!("quewd-session-bridge: serving Quewd on http://{address}");
    let hermes = Arc::new(Hermes::local(home.clone()));
    let access = Arc::new(Access::quewd(settings));
    axum::serve(listener, router(home, hermes, access))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
}
