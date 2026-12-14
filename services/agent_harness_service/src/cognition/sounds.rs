//! Owner-only access to the purchased SFX library, served from Quewd's own R2
//! (bucket `media`) by reference. Read-only: it lists a server-side catalog and
//! hands back short-lived signed GET links for the bytes. Nothing here reaches
//! legacy quewd.com, and nothing is public — a caller who is not the library
//! owner gets a 404.
//!
//! The catalog is a server-side JSONL snapshot of the owned library (one item
//! per line); it is not in git or the web bundle, and its path and the owner's
//! user id come from the environment. With either unset the routes answer 404,
//! so the feature is simply off until configured.

use axum::{
    extract::{FromRef, Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use import_quewd::media::MediaSigner;
use quewd_authorization::{
    MacroAuthorizationExtractor, MacroAuthorizationService, MacroAuthorizationState, UserOrInternal,
};
use quewd_env_var::maybe_env_var;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Arc;

maybe_env_var! {
    /// Absolute path on the service host to the SFX catalog JSONL snapshot.
    pub struct SfxCatalogPath;
}
maybe_env_var! {
    /// The `MacroUserId` that owns the purchased SFX library; only this user
    /// may list or play it.
    pub struct SfxLibraryOwnerId;
}

/// Substitute roles, in order, when the asked one is absent. `waveform` is
/// peaks JSON, not audio, so it is never an audio substitute: a waveform
/// request still matches its own role exactly first.
const FALLBACK_ORDER: [&str; 3] = ["original", "prepared", "preview"];

/// A role a caller may ask for. The stored data carries more (`prepared`), but
/// those are only fallbacks, never asked for directly.
#[derive(Clone, Copy, Debug, Deserialize, strum::AsRefStr)]
#[serde(rename_all = "snake_case")]
#[strum(serialize_all = "snake_case")]
enum Role {
    Preview,
    Original,
    Waveform,
}

/// One stored location of an item in R2 (extra fields in the row are ignored).
#[derive(Clone, Debug, Deserialize)]
struct Location {
    role: String,
    bucket: String,
    key: String,
}

/// One catalog line, as far as the app reads it; the snapshot carries more
/// fields (sha256, status, duration…) which serde ignores here.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogLine {
    id: String,
    name: String,
    pack: Option<String>,
    bytes: Option<i64>,
    #[serde(default)]
    hidden: bool,
    #[serde(default)]
    locations: Vec<Location>,
}

/// One owned sound, as the app serves it.
#[derive(Clone, Debug)]
struct Sound {
    id: String,
    name: String,
    pack: String,
    folder: String,
    bytes: Option<i64>,
    locations: Vec<Location>,
}

impl Sound {
    /// A location for the asked role, falling back through [`FALLBACK_ORDER`].
    fn location_for(&self, asked: &str) -> Option<&Location> {
        self.locations.iter().find(|l| l.role == asked).or_else(|| {
            FALLBACK_ORDER
                .iter()
                .find_map(|r| self.locations.iter().find(|l| &l.role == r))
        })
    }
}

/// The owned SFX library in memory, read once at startup.
pub struct SoundLibrary {
    owner: String,
    sounds: Vec<Sound>,
    by_id: BTreeMap<String, usize>,
}

impl SoundLibrary {
    /// Read the JSONL at `path` for `owner`. Lines that don't parse are skipped
    /// (a snapshot may carry rows we don't model), never fatal; hidden rows are
    /// dropped. Retired items stay visible on purpose — parity with the local
    /// server the desktop used before.
    pub fn load(path: &str, owner: String) -> std::io::Result<Self> {
        let text = std::fs::read_to_string(path)?;
        let mut sounds = Vec::new();
        let mut by_id = BTreeMap::new();
        for line in text.lines().filter(|l| !l.trim().is_empty()) {
            let Ok(row) = serde_json::from_str::<CatalogLine>(line) else {
                continue;
            };
            if row.hidden {
                continue;
            }
            let pack = row.pack.unwrap_or_default();
            let folder = folder_of(&row.locations, &pack);
            by_id.insert(row.id.clone(), sounds.len());
            sounds.push(Sound {
                id: row.id,
                name: row.name,
                pack,
                folder,
                bytes: row.bytes,
                locations: row.locations,
            });
        }
        Ok(Self {
            owner,
            sounds,
            by_id,
        })
    }

    fn get(&self, id: &str) -> Option<&Sound> {
        self.by_id.get(id).and_then(|&i| self.sounds.get(i))
    }
}

/// Best-effort folder for grouping: the path segment right after the pack name
/// in the original key, else the directory just above the filename, else empty.
/// Keys are path-shaped and vary by library, so this is a label, not a contract.
fn folder_of(locations: &[Location], pack: &str) -> String {
    let Some(key) = locations
        .iter()
        .find(|l| l.role == "original")
        .or_else(|| locations.first())
        .map(|l| l.key.as_str())
    else {
        return String::new();
    };
    let parts: Vec<&str> = key.split('/').filter(|p| !p.is_empty()).collect();
    if let Some(pos) = parts.iter().position(|p| *p == pack) {
        // The segment after the pack, as long as it isn't the filename itself.
        if pos + 2 < parts.len() {
            if let Some(next) = parts.get(pos + 1) {
                return (*next).to_owned();
            }
        }
    }
    parts
        .iter()
        .rev()
        .nth(1)
        .map(|p| (*p).to_owned())
        .unwrap_or_default()
}

/// What the routes run on.
pub struct SoundsRouterState<Auth> {
    pub authorization_state: MacroAuthorizationState<Auth>,
    /// Signs GET links from R2; `None` when the R2 settings are unset.
    pub media: Option<MediaSigner>,
    /// The owned library; `None` (feature off) when the catalog path or owner
    /// id is unset, or the file could not be read.
    pub library: Option<Arc<SoundLibrary>>,
}

impl<Auth> Clone for SoundsRouterState<Auth> {
    fn clone(&self) -> Self {
        Self {
            authorization_state: self.authorization_state.clone(),
            media: self.media.clone(),
            library: self.library.clone(),
        }
    }
}

impl<Auth> FromRef<SoundsRouterState<Auth>> for MacroAuthorizationState<Auth> {
    fn from_ref(state: &SoundsRouterState<Auth>) -> Self {
        state.authorization_state.clone()
    }
}

impl<Auth> SoundsRouterState<Auth> {
    /// Build from the environment: `MediaSigner::from_env()`, `SFX_CATALOG_PATH`
    /// and `SFX_LIBRARY_OWNER_ID`. Any missing piece leaves the feature off.
    pub fn from_env(authorization_state: MacroAuthorizationState<Auth>) -> Self {
        let media = MediaSigner::from_env();
        let library = match (set(SfxCatalogPath::new()), set(SfxLibraryOwnerId::new())) {
            (Some(path), Some(owner)) => match SoundLibrary::load(&path, owner) {
                Ok(lib) => Some(Arc::new(lib)),
                Err(err) => {
                    tracing::warn!(error = %err, "SFX catalog unreadable; sounds off");
                    None
                }
            },
            _ => None,
        };
        Self {
            authorization_state,
            media,
            library,
        }
    }
}

fn set<T: AsRef<str>>(value: Option<T>) -> Option<String> {
    value
        .map(|v| v.as_ref().to_owned())
        .filter(|v| !v.is_empty())
}

/// The routes, mounted next to the other `/quewd/*` routes.
pub fn sounds_router<Auth, Global>(state: SoundsRouterState<Auth>) -> Router<Global>
where
    Auth: MacroAuthorizationService,
    Global: Send + Sync,
{
    Router::new()
        .route("/quewd/sounds", get(list_handler::<Auth>))
        .route("/quewd/sounds/packs", get(packs_handler::<Auth>))
        .route("/quewd/sounds/{id}/file", get(file_handler::<Auth>))
        .with_state(state)
}

/// Not the library owner, feature off, or item/role not found: all 404, so
/// nothing about the owned library leaks to a non-owner.
struct NotFound;

impl IntoResponse for NotFound {
    fn into_response(self) -> Response {
        (StatusCode::NOT_FOUND, "not found").into_response()
    }
}

/// The library, only if the caller owns it.
fn owned<'a, Auth: MacroAuthorizationService>(
    state: &'a SoundsRouterState<Auth>,
    auth: &MacroAuthorizationExtractor<Auth, UserOrInternal>,
) -> Result<&'a SoundLibrary, NotFound> {
    let library = state.library.as_deref().ok_or(NotFound)?;
    if auth.authorization.user.macro_user_id.as_ref() != library.owner.as_str() {
        return Err(NotFound);
    }
    Ok(library)
}

#[derive(Deserialize)]
struct ListQuery {
    #[serde(default)]
    q: String,
    library: Option<String>,
    folder: Option<String>,
    limit: Option<usize>,
    offset: Option<usize>,
}

#[derive(Serialize)]
struct SoundOut {
    id: String,
    name: String,
    pack: String,
    folder: String,
    #[serde(rename = "sizeBytes")]
    size_bytes: Option<i64>,
    available: bool,
}

#[derive(Serialize)]
struct ListResponse {
    total: usize,
    offset: usize,
    items: Vec<SoundOut>,
}

/// The most items one list call returns.
const MAX_LIMIT: usize = 500;

#[tracing::instrument(skip_all)]
async fn list_handler<Auth: MacroAuthorizationService>(
    State(state): State<SoundsRouterState<Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
    Query(q): Query<ListQuery>,
) -> Result<Json<ListResponse>, NotFound> {
    let library = owned(&state, &authorization)?;
    let needle = q.q.trim().to_lowercase();
    let matched: Vec<&Sound> = library
        .sounds
        .iter()
        .filter(|s| q.library.as_ref().is_none_or(|p| &s.pack == p))
        .filter(|s| q.folder.as_ref().is_none_or(|f| &s.folder == f))
        .filter(|s| needle.is_empty() || s.name.to_lowercase().contains(&needle))
        .collect();
    let offset = q.offset.unwrap_or(0);
    let limit = q.limit.unwrap_or(100).min(MAX_LIMIT);
    let items = matched
        .iter()
        .skip(offset)
        .take(limit)
        .map(|s| SoundOut {
            id: s.id.clone(),
            name: s.name.clone(),
            pack: s.pack.clone(),
            folder: s.folder.clone(),
            size_bytes: s.bytes,
            available: !s.locations.is_empty(),
        })
        .collect();
    Ok(Json(ListResponse {
        total: matched.len(),
        offset,
        items,
    }))
}

#[derive(Serialize)]
struct FolderOut {
    name: String,
    count: usize,
}

#[derive(Serialize)]
struct PackOut {
    name: String,
    count: usize,
    folders: Vec<FolderOut>,
}

#[derive(Serialize)]
struct PacksResponse {
    packs: Vec<PackOut>,
}

#[tracing::instrument(skip_all)]
async fn packs_handler<Auth: MacroAuthorizationService>(
    State(state): State<SoundsRouterState<Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
) -> Result<Json<PacksResponse>, NotFound> {
    let library = owned(&state, &authorization)?;
    // pack -> (count, folder -> count), ordered for a stable UI.
    let mut packs: BTreeMap<&str, (usize, BTreeMap<&str, usize>)> = BTreeMap::new();
    for s in &library.sounds {
        let entry = packs.entry(&s.pack).or_default();
        entry.0 += 1;
        if !s.folder.is_empty() {
            *entry.1.entry(&s.folder).or_default() += 1;
        }
    }
    let packs = packs
        .into_iter()
        .filter(|(name, _)| !name.is_empty())
        .map(|(name, (count, folders))| PackOut {
            name: name.to_owned(),
            count,
            folders: folders
                .into_iter()
                .map(|(name, count)| FolderOut {
                    name: name.to_owned(),
                    count,
                })
                .collect(),
        })
        .collect();
    Ok(Json(PacksResponse { packs }))
}

#[derive(Deserialize)]
struct FileQuery {
    /// preview | original | waveform (default preview); falls back when absent.
    role: Option<Role>,
}

#[derive(Serialize)]
struct FileUrlResponse {
    /// Short-lived signed URL; fetched on open, never stored.
    url: String,
}

/// A fresh signed GET for one owned sound, as JSON (the audio element can't
/// carry the caller's token, so the app fetches the URL, then plays it). Owner
/// only.
#[tracing::instrument(skip_all, fields(sound_id = %id))]
async fn file_handler<Auth: MacroAuthorizationService>(
    State(state): State<SoundsRouterState<Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
    Path(id): Path<String>,
    Query(q): Query<FileQuery>,
) -> Result<Json<FileUrlResponse>, NotFound> {
    let library = owned(&state, &authorization)?;
    let sound = library.get(&id).ok_or(NotFound)?;
    let asked = q.role.unwrap_or(Role::Preview);
    let location = sound.location_for(asked.as_ref()).ok_or(NotFound)?;
    let media = state.media.as_ref().ok_or(NotFound)?;
    let url = media
        .sign(&location.bucket, &location.key)
        .await
        .ok_or(NotFound)?;
    Ok(Json(FileUrlResponse { url }))
}

#[cfg(test)]
mod test;
