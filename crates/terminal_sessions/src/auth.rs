//! Who may use the bridge: Quewd, and nobody else.
//!
//! Every request carries a Quewd bearer token: the signed-in person's Quewd
//! API token from the app, or an agent's or bot's own Quewd token. The bridge
//! does not judge tokens itself; it asks Quewd's authentication service
//! (`GET /user/me`, the endpoint the app itself uses), which accepts people,
//! agents and bots alike, and then checks the answer against the owners this
//! Mac trusts. Answers are cached briefly so polling stays cheap.

use std::collections::HashMap;
use std::hash::{BuildHasher, Hasher};
use std::sync::Arc;
use std::time::Duration;

use futures::future::BoxFuture;
use serde::Deserialize;
use tokio::sync::Mutex;
use tokio::time::Instant;

/// How long a yes from Quewd is trusted before asking again.
const ALLOWED_FOR: Duration = Duration::from_secs(60);
/// How long a no is remembered, so a bad caller cannot flood Quewd.
const REFUSED_FOR: Duration = Duration::from_secs(5);
/// How long Quewd may take to answer.
const VERIFY_TIMEOUT: Duration = Duration::from_secs(10);

/// Who Quewd says a token belongs to.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Caller {
    /// Quewd user id (`macro|...`); an agent's token carries its owner's.
    pub user_id: String,
    /// The caller's organization, when it has one.
    #[serde(default)]
    pub organization_id: Option<i64>,
}

/// Asks Quewd who a token belongs to; `None` = not a valid Quewd token.
pub type Verify = dyn Fn(String) -> BoxFuture<'static, Option<Caller>> + Send + Sync;

/// What this Mac's bridge trusts. Read from
/// `~/.config/quewd/session-bridge.json`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Quewd's authentication service, e.g. `http://localhost:8080` locally.
    pub auth_url: String,
    /// Quewd users (people, agents' owners) allowed in.
    pub allowed_users: Vec<String>,
    /// Quewd organizations (teams) whose members and agents are allowed in.
    pub allowed_organizations: Vec<i64>,
    /// Exact web origins of the Quewd app that may call from a browser.
    pub origins: Vec<String>,
}

/// The app origins every install accepts: the desktop shell and the hosted app.
pub const DEFAULT_ORIGINS: [&str; 3] = [
    "tauri://localhost",
    "https://tauri.localhost",
    "https://app.quewd.com",
];

/// The bridge's gate.
pub struct Access {
    verify: Arc<Verify>,
    settings: Settings,
    seen: Mutex<HashMap<u64, (Option<Caller>, Instant)>>,
    salt: std::collections::hash_map::RandomState,
}

impl Access {
    /// A gate that asks `verify` about tokens.
    pub fn new(settings: Settings, verify: Arc<Verify>) -> Self {
        Self {
            verify,
            settings,
            seen: Mutex::new(HashMap::new()),
            salt: std::collections::hash_map::RandomState::new(),
        }
    }

    /// A gate that asks Quewd's authentication service at `settings.auth_url`.
    pub fn quewd(settings: Settings) -> Self {
        let client = reqwest::Client::builder()
            .timeout(VERIFY_TIMEOUT)
            .build()
            .unwrap_or_default();
        let base = settings.auth_url.trim_end_matches('/').to_owned();
        let verify: Arc<Verify> = Arc::new(move |token: String| {
            let client = client.clone();
            let url = format!("{base}/user/me");
            Box::pin(async move {
                let response = client.get(url).bearer_auth(token).send().await.ok()?;
                if !response.status().is_success() {
                    return None;
                }
                response.json::<Caller>().await.ok()
            })
        });
        Self::new(settings, verify)
    }

    /// Whether a browser page at `origin` is the Quewd app.
    pub fn origin_allowed(&self, origin: &str) -> bool {
        DEFAULT_ORIGINS.contains(&origin) || self.settings.origins.iter().any(|o| o == origin)
    }

    /// Whether `token` is a Quewd token of someone this Mac trusts.
    pub async fn allows(&self, token: &str) -> bool {
        self.caller(token).await.is_some()
    }

    /// Who `token` belongs to, if it is a Quewd token of someone this Mac
    /// trusts.
    pub async fn caller(&self, token: &str) -> Option<Caller> {
        if token.is_empty() {
            return None;
        }
        let key = {
            let mut hasher = self.salt.build_hasher();
            hasher.write(token.as_bytes());
            hasher.finish()
        };
        if let Some((caller, at)) = self.seen.lock().await.get(&key).cloned() {
            let fresh_for = if caller.is_some() {
                ALLOWED_FOR
            } else {
                REFUSED_FOR
            };
            if at.elapsed() < fresh_for {
                return caller;
            }
        }
        let caller = (self.verify)(token.to_owned())
            .await
            .filter(|caller| self.trusts(caller));
        let mut seen = self.seen.lock().await;
        seen.retain(|_, (_, at)| at.elapsed() < ALLOWED_FOR);
        seen.insert(key, (caller.clone(), Instant::now()));
        caller
    }

    fn trusts(&self, caller: &Caller) -> bool {
        self.settings.allowed_users.contains(&caller.user_id)
            || caller
                .organization_id
                .is_some_and(|org| self.settings.allowed_organizations.contains(&org))
    }
}

#[cfg(test)]
pub(crate) mod test;
