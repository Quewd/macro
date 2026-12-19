//! Drive actions over the person's imported files and folders: search by
//! name and path, rename and move (`name`, `folderId`, `path`), and new
//! folders. Only the caller's own rows of source `quewd` are read or changed,
//! and only in this app: nothing is written to quewd.com. Edits live under
//! the row's `local` key so the next sync keeps them (see `sync.rs`).

use crate::ids::{APP_FOLDER_PREFIX, LOCAL, SOURCE, effective, foreign_id, link_id};
use crate::inbound::{Error, FILE_FIELDS_NOT_SENT, ItemResponse, QuewdRouterState, user_key};
use axum::{
    Json,
    extract::{Query, State},
};
use connectors::McpConnectionsService;
use quewd_authorization::{MacroAuthorizationExtractor, MacroAuthorizationService, UserOrInternal};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::{Postgres, QueryBuilder};
use std::collections::{BTreeMap, BTreeSet};
use uuid::Uuid;

/// What a search matches, as the person sees it (their own edits first), in
/// lower case, with `- _ . / ( ) [ ] , +` read as spaces and a space in front,
/// so ` cl` is "a word starting with cl". The two search indexes are built on
/// exactly these expressions (migration `quewd_search_trgm`, one index
/// with both): change them together.
/// Name and folder path: words of three letters or more match anywhere.
const HAYSTACK: &str = "(' ' || translate(lower(COALESCE(f.metadata->'local'->>'name', f.metadata->>'name', '') || ' ' || COALESCE(f.metadata->'local'->>'path', f.metadata->>'path', '')), '-_./()[],+', '          '))";
/// Name only: one- and two-letter words match the start of a word in the
/// name, as Drive does (two letters anywhere would match nearly everything).
const NAME_WORDS: &str = "(' ' || translate(lower(COALESCE(f.metadata->'local'->>'name', f.metadata->>'name', '')), '-_./()[],+', '          '))";
const NAME: &str = "COALESCE(f.metadata->'local'->>'name', f.metadata->>'name', '')";
const PATH: &str = "COALESCE(f.metadata->'local'->>'path', f.metadata->>'path', '')";

// The kinds the web shows, by extension (apps/web drive-items.ts and
// drive-facets.ts): `.ts` and other code are documents, never video. Suffix
// from plain string cuts, not a regex per row: a word can match 50,000 rows.
const VIDEO: &str = "'mp4','mkv','webm','avi','mov','wmv','mpg','mpeg','m4v','flv','f4v'";
const IMAGE: &str = "'png','jpg','jpeg','gif','svg','webp','avif','bmp','ico'";
const AUDIO: &str = "'mp3','wav','ogg','flac','aac','m4a','wma','mid','midi'";
/// Read as spaces in the search text, the same as in [`HAYSTACK`].
const SEPARATORS: &[char] = &['-', '_', '.', '/', '(', ')', '[', ']', ',', '+'];

const MAX_WORDS: usize = 8;
const MAX_CHANGES: usize = 500;

#[derive(Deserialize)]
pub struct SearchQuery {
    pub q: String,
    /// video | image | audio | document | folder
    #[serde(rename = "type")]
    pub kind: Option<String>,
    pub limit: Option<i64>,
    /// The `nextCursor` of the page before.
    pub cursor: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub quewd_id: String,
    /// file | folder
    pub kind: String,
    pub metadata: Value,
    /// The folder's own path, or the path of the folder a file is in.
    pub path: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub results: Vec<SearchResult>,
    pub next_cursor: Option<String>,
}

/// `word` with LIKE's own characters taken literally.
pub(crate) fn literal(word: &str) -> String {
    word.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

/// `%word%`, matching the word anywhere.
fn contains(word: &str) -> String {
    format!("%{}%", literal(word))
}

/// The words of a query, lower case, at most [`MAX_WORDS`], each once.
pub fn words(q: &str) -> Vec<String> {
    let mut seen = BTreeSet::new();
    q.to_lowercase()
        .split_whitespace()
        .filter(|w| seen.insert(w.to_string()))
        .take(MAX_WORDS)
        .map(str::to_owned)
        .collect()
}

/// The search SQL for `words`: every word must match. Keys are worked out
/// once per row (the `OFFSET 0` subqueries keep Postgres from repeating
/// them), and the page's metadata is read for its rows only.
pub fn search_sql<'a>(
    owner: &'a str,
    words: &'a [String],
    kind: Option<&'a str>,
    limit: i64,
    offset: i64,
) -> QueryBuilder<'a, Postgres> {
    search_sql_with("", owner, words, kind, limit, offset)
}

/// [`search_sql`] after `prefix` (`EXPLAIN (ANALYZE, BUFFERS) ` in the size test).
pub fn search_sql_with<'a>(
    prefix: &str,
    owner: &'a str,
    words: &'a [String],
    kind: Option<&'a str>,
    limit: i64,
    offset: i64,
) -> QueryBuilder<'a, Postgres> {
    let mut b = QueryBuilder::new(format!(
        "{prefix}WITH page AS (SELECT f.id, f.foreign_entity_id AS fid, c.cat, c.low, c.tier, \
         CASE c.cat WHEN 'folder' THEN 0 WHEN 'video' THEN 1 WHEN 'image' THEN 2 WHEN 'audio' THEN 2 ELSE 3 END AS rank, \
         length(n.lname) AS len, n.lname FROM foreign_entity f \
         CROSS JOIN LATERAL (SELECT lower({NAME}) AS lname OFFSET 0) n \
         CROSS JOIN LATERAL (SELECT CASE WHEN strpos(n.lname, '.') > 0 THEN reverse(split_part(reverse(n.lname), '.', 1)) END AS ext OFFSET 0) e \
         CROSS JOIN LATERAL (SELECT CASE WHEN f.foreign_entity_id LIKE 'folder:%' THEN 'folder' \
           WHEN e.ext IN ({VIDEO}) THEN 'video' WHEN e.ext IN ({IMAGE}) THEN 'image' \
           WHEN e.ext IN ({AUDIO}) THEN 'audio' \
           WHEN length(e.ext) BETWEEN 1 AND 6 AND e.ext !~ '[^a-z0-9]' THEN 'document' \
           WHEN lower(COALESCE(f.metadata->>'mime', '')) LIKE 'video/%' OR f.metadata->>'type' = 'video' THEN 'video' \
           WHEN lower(COALESCE(f.metadata->>'mime', '')) LIKE 'image/%' OR f.metadata->>'type' = 'image' THEN 'image' \
           WHEN lower(COALESCE(f.metadata->>'mime', '')) LIKE 'audio/%' OR f.metadata->>'type' = 'audio' THEN 'audio' \
           ELSE 'document' END AS cat, \
           (COALESCE(e.ext = 'json', false) OR (n.lname LIKE 'frame%' AND (substr(n.lname, 6, 1) BETWEEN '0' AND '9' \
             OR (substr(n.lname, 6, 1) IN ('-', '_', ' ') AND substr(n.lname, 7, 1) BETWEEN '0' AND '9')))) AS low, \
           CASE WHEN n.lname = "
    ));
    // Frames and json sink below everything; folders come before files, as in
    // Drive; then a name that is the query, starts with it, holds every word,
    // or only its folder path does; then videos, pictures and sound,
    // documents; then shorter names.
    let whole = words.join(" ");
    b.push_bind(whole.clone());
    b.push(" THEN 0 WHEN n.lname LIKE ");
    b.push_bind(format!("{}%", literal(&whole)));
    b.push(" THEN 1 WHEN n.lname LIKE ALL(");
    b.push_bind(words.iter().map(|w| contains(w)).collect::<Vec<_>>());
    // `'quewd'` is written out, not bound, so the planner can always use the
    // partial search indexes.
    b.push(
        ") THEN 2 ELSE 3 END AS tier OFFSET 0) c \
         WHERE f.foreign_entity_source = 'quewd' AND COALESCE(f.metadata->'local'->>'hidden', '') <> 'true' AND f.stored_for_id = ",
    );
    b.push_bind(owner);
    b.push(" AND f.stored_for_auth_entity = 'user' AND (f.foreign_entity_id LIKE 'file:%' OR f.foreign_entity_id LIKE 'folder:%')");
    for word in words {
        let spaced: String = word
            .chars()
            .map(|c| if SEPARATORS.contains(&c) { ' ' } else { c })
            .collect();
        if spaced.trim().chars().count() < 3 {
            b.push(format!(" AND {NAME_WORDS} LIKE "));
            b.push_bind(format!("% {}%", literal(spaced.trim())));
        } else {
            b.push(format!(" AND {HAYSTACK} LIKE "));
            b.push_bind(contains(&spaced));
        }
    }
    b.push(" AND (");
    b.push_bind(kind);
    b.push("::text IS NULL OR c.cat = ");
    b.push_bind(kind);
    b.push(") ORDER BY low, c.cat <> 'folder', tier, rank, len, lname, fid LIMIT ");
    b.push_bind(limit + 1);
    b.push(" OFFSET ");
    b.push_bind(offset);
    b.push(
        ") SELECT p.fid, CASE WHEN jsonb_typeof(f.metadata) = 'object' THEN f.metadata || jsonb_build_object('importedAt', f.created_at) ELSE f.metadata END, p.cat FROM page p JOIN foreign_entity f ON f.id = p.id \
         ORDER BY p.low, p.cat <> 'folder', p.tier, p.rank, p.len, p.lname, p.fid",
    );
    b
}

/// Metadata as sent: the person's edits applied, and for files without the
/// fields the app never reads.
fn sent(kind: &str, metadata: &Value) -> Value {
    let mut out = effective(metadata);
    if kind == "file"
        && let Some(object) = out.as_object_mut()
    {
        for field in FILE_FIELDS_NOT_SENT {
            object.remove(field);
        }
    }
    out
}

fn split(fid: &str) -> (String, String) {
    match fid.split_once(':') {
        Some((kind, id)) => (kind.to_owned(), id.to_owned()),
        None => (String::new(), fid.to_owned()),
    }
}

#[tracing::instrument(skip_all)]
pub(crate) async fn search_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
    Query(q): Query<SearchQuery>,
) -> Result<Json<SearchResponse>, Error> {
    let kind = q.kind.filter(|k| !k.is_empty());
    if let Some(k) = &kind
        && !matches!(
            k.as_str(),
            "video" | "image" | "audio" | "document" | "folder"
        )
    {
        return Err(Error::Invalid("unknown type"));
    }
    let words = words(&q.q);
    if words.is_empty() {
        return Ok(Json(SearchResponse {
            results: Vec::new(),
            next_cursor: None,
        }));
    }
    let limit = q.limit.unwrap_or(50).clamp(1, 100);
    let offset = match q.cursor.as_deref().filter(|c| !c.is_empty()) {
        None => 0,
        Some(c) => c
            .parse::<i64>()
            .ok()
            .filter(|o| *o >= 0)
            .ok_or(Error::Invalid("bad cursor"))?,
    };
    let owner = user_key(&authorization);
    let rows: Vec<(String, Value, String)> =
        search_sql(&owner, &words, kind.as_deref(), limit, offset)
            .build_query_as()
            // A fresh plan every time: a generic plan could skip the index.
            .persistent(false)
            .fetch_all(&state.db)
            .await
            .map_err(|error| {
                tracing::warn!(error = ?error, "quewd search failed");
                Error::Failed
            })?;
    let more = rows.len() as i64 > limit;
    let rows: Vec<_> = rows.into_iter().take(limit as usize).collect();

    // The folder each file is in, for its path (one read for the page).
    let folder_ids: Vec<String> = rows
        .iter()
        .filter(|(fid, _, _)| fid.starts_with("file:"))
        .filter_map(|(_, m, _)| {
            effective(m)["folderId"]
                .as_str()
                .map(|id| foreign_id("folder", id))
        })
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let folders: BTreeMap<String, String> = if folder_ids.is_empty() {
        BTreeMap::new()
    } else {
        sqlx::query_as::<_, (String, String)>(&format!(
            "SELECT f.foreign_entity_id, {PATH} FROM foreign_entity f \
             WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.foreign_entity_id = ANY($3)"
        ))
        .bind(SOURCE)
        .bind(&owner)
        .bind(&folder_ids)
        .fetch_all(&state.db)
        .await
        .map_err(|_| Error::Failed)?
        .into_iter()
        .collect()
    };
    let results = rows
        .into_iter()
        .map(|(fid, metadata, _)| {
            let (kind, quewd_id) = split(&fid);
            let seen = effective(&metadata);
            let path = if kind == "folder" {
                seen["path"].as_str().map(str::to_owned)
            } else {
                seen["folderId"]
                    .as_str()
                    .and_then(|id| folders.get(&foreign_id("folder", id)).cloned())
                    .or_else(|| seen["path"].as_str().map(str::to_owned))
            };
            SearchResult {
                metadata: sent(&kind, &metadata),
                quewd_id,
                kind,
                path,
            }
        })
        .collect();
    Ok(Json(SearchResponse {
        results,
        next_cursor: more.then(|| (offset + limit).to_string()),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditRequest {
    pub changes: Vec<Change>,
}

/// One file or folder's new name, folder or path. Fields left out keep their value.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Change {
    pub quewd_id: String,
    pub name: Option<String>,
    pub folder_id: Option<String>,
    pub path: Option<String>,
    /// Undo of New folder: hides an empty folder made in the app (`true`), or
    /// shows it again (`false`). Nothing is deleted.
    pub hidden: Option<bool>,
    /// Star (`true`) or unstar (`false`) a file or folder. Only this app's mark.
    pub starred: Option<bool>,
    /// Move to Trash (`true`) or restore (`false`). The row is only hidden:
    /// nothing is deleted here or on quewd.com. A folder takes what is inside it.
    pub trashed: Option<bool>,
}

#[derive(Serialize)]
pub struct EditResponse {
    /// The changed files and folders as the person now sees them.
    pub items: Vec<ItemResponse>,
    /// How many files and folders inside moved folders got the new path too.
    pub descendants: usize,
}

/// A name the app accepts: not empty, no `/`, no control characters.
pub(crate) fn check_name(name: &str) -> Result<String, Error> {
    let name = name.trim();
    if name.is_empty() {
        return Err(Error::Invalid("a name cannot be empty"));
    }
    if name.contains('/') || name.chars().any(char::is_control) {
        return Err(Error::Invalid("a name cannot hold / or control characters"));
    }
    if name.chars().count() > 255 {
        return Err(Error::Invalid("a name is at most 255 characters"));
    }
    Ok(name.to_owned())
}

/// A folder path the app accepts: `A/B/C`, no empty parts.
pub(crate) fn check_path(path: &str) -> Result<String, Error> {
    let path = path.trim();
    if path.is_empty() || path.len() > 4096 || path.split('/').any(|part| part.trim().is_empty()) {
        return Err(Error::Invalid("a path is names joined by /"));
    }
    Ok(path.to_owned())
}

/// Sets the person's own value for `key`; a value equal to quewd.com's
/// drops the edit, so an undo leaves the row as synced.
pub fn set_local(metadata: &mut Value, key: &str, value: &str) {
    let Some(object) = metadata.as_object_mut() else {
        return;
    };
    let upstream = object.get(key).and_then(Value::as_str) == Some(value);
    let mut local = match object.remove(LOCAL) {
        Some(Value::Object(local)) => local,
        _ => Map::new(),
    };
    if upstream {
        local.remove(key);
    } else {
        local.insert(key.to_owned(), Value::String(value.to_owned()));
    }
    if !local.is_empty() {
        object.insert(LOCAL.to_owned(), Value::Object(local));
    }
}

fn path_of(metadata: &Value) -> Option<String> {
    effective(metadata)["path"].as_str().map(str::to_owned)
}

#[tracing::instrument(skip_all, fields(changes = request.changes.len()))]
pub(crate) async fn edit_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
    Json(request): Json<EditRequest>,
) -> Result<Json<EditResponse>, Error> {
    let changes = request.changes;
    if changes.is_empty() || changes.len() > MAX_CHANGES {
        return Err(Error::Invalid("between 1 and 500 changes"));
    }
    let mut ids = BTreeSet::new();
    for change in &changes {
        if !ids.insert(change.quewd_id.as_str()) {
            return Err(Error::Invalid("each file or folder once"));
        }
        if change.name.is_none()
            && change.folder_id.is_none()
            && change.path.is_none()
            && change.hidden.is_none()
            && change.starred.is_none()
            && change.trashed.is_none()
        {
            return Err(Error::Invalid("nothing to change"));
        }
    }
    let owner = user_key(&authorization);
    let mut tx = state.db.begin().await.map_err(|_| Error::Failed)?;
    // One edit or New folder at a time per person: two cannot both find a
    // place free and take it.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(format!("quewd-drive:{owner}"))
        .execute(&mut *tx)
        .await
        .map_err(|_| Error::Failed)?;

    let wanted: Vec<String> = changes
        .iter()
        .flat_map(|c| {
            [
                foreign_id("file", &c.quewd_id),
                foreign_id("folder", &c.quewd_id),
            ]
        })
        .collect();
    let found: Vec<(Uuid, String, Value)> = sqlx::query_as(
        "SELECT id, foreign_entity_id, metadata FROM foreign_entity \
         WHERE foreign_entity_source = $1 AND stored_for_id = $2 AND stored_for_auth_entity = 'user' \
         AND foreign_entity_id = ANY($3) FOR UPDATE",
    )
    .bind(SOURCE)
    .bind(&owner)
    .bind(&wanted)
    .fetch_all(&mut *tx)
    .await
    .map_err(|_| Error::Failed)?;
    let mut rows: BTreeMap<String, (Uuid, String, Value)> = BTreeMap::new();
    for (id, fid, metadata) in found {
        let (kind, quewd_id) = split(&fid);
        rows.insert(quewd_id, (id, kind, metadata));
    }

    // Every target folder must be one of the caller's own, and not hidden.
    let targets: Vec<String> = changes
        .iter()
        .filter_map(|c| c.folder_id.as_ref().map(|id| foreign_id("folder", id)))
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    if !targets.is_empty() {
        let n: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM foreign_entity WHERE foreign_entity_source = $1 AND stored_for_id = $2 \
             AND stored_for_auth_entity = 'user' AND foreign_entity_id = ANY($3) \
             AND COALESCE(metadata->'local'->>'hidden', '') <> 'true'",
        )
        .bind(SOURCE)
        .bind(&owner)
        .bind(&targets)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| Error::Failed)?;
        if n as usize != targets.len() {
            return Err(Error::NotFound);
        }
    }

    let mut moved_folders: Vec<(String, String)> = Vec::new();
    // Trash and restore of folders, whose contents follow after this loop.
    let mut trash_folders: Vec<(String, String, bool)> = Vec::new();
    let mut write: Vec<(Uuid, Value)> = Vec::new();
    let mut order: Vec<(String, String, Value)> = Vec::new();
    for change in &changes {
        let Some((id, kind, metadata)) = rows.get(&change.quewd_id) else {
            return Err(Error::NotFound);
        };
        let mut metadata = metadata.clone();
        let mut new_path = change.path.clone();
        if let Some(name) = &change.name {
            let name = check_name(name)?;
            // A renamed folder's path ends in its new name, as in Drive,
            // unless the change says where it goes.
            if kind == "folder"
                && new_path.is_none()
                && let Some(old) = path_of(&rows[&change.quewd_id].2)
            {
                new_path = Some(match old.rsplit_once('/') {
                    Some((parent, _)) => format!("{parent}/{name}"),
                    None => name.clone(),
                });
            }
            set_local(&mut metadata, "name", &name);
        }
        if let Some(folder) = &change.folder_id {
            if kind == "folder" {
                return Err(Error::Invalid("a folder moves by its path"));
            }
            set_local(&mut metadata, "folderId", folder);
        }
        if let Some(path) = &new_path {
            let path = check_path(path)?;
            if kind == "folder"
                && let Some(old) = path_of(&rows[&change.quewd_id].2)
                && old != path
            {
                if path.starts_with(&format!("{old}/")) {
                    return Err(Error::Invalid("a folder cannot go inside itself"));
                }
                moved_folders.push((old, path.clone()));
            }
            set_local(&mut metadata, "path", &path);
        }
        if let Some(hide) = change.hidden {
            if kind != "folder" || !change.quewd_id.starts_with(APP_FOLDER_PREFIX) {
                return Err(Error::Invalid(
                    "only a folder made in the app can be hidden",
                ));
            }
            let place = path_of(&metadata).unwrap_or_default();
            if hide && !folder_is_empty(&mut tx, &owner, &change.quewd_id, &place).await? {
                return Err(Error::Invalid("only an empty folder can be hidden"));
            }
            // Shown again: its place must still be free.
            if !hide && folder_at(&mut tx, &owner, &[*id], &place).await? {
                return Err(Error::Taken);
            }
            set_hidden(&mut metadata, hide);
        }
        if let Some(star) = change.starred {
            set_flag(&mut metadata, "starred", star.then_some(Value::Bool(true)));
        }
        if let Some(trash) = change.trashed {
            if trash {
                set_flag(&mut metadata, "trashed", Some(Value::Bool(true)));
                set_flag(&mut metadata, "hidden", Some(Value::Bool(true)));
            } else {
                // Back where it was: a folder needs its place to be free.
                let place = path_of(&metadata).unwrap_or_default();
                if kind == "folder" && folder_at(&mut tx, &owner, &[*id], &place).await? {
                    return Err(Error::Taken);
                }
                for key in ["trashed", "hidden", "trashedWith"] {
                    set_flag(&mut metadata, key, None);
                }
            }
            if kind == "folder" {
                trash_folders.push((change.quewd_id.clone(), path_of(&metadata).unwrap_or_default(), trash));
            }
        }
        write.push((*id, metadata.clone()));
        order.push((change.quewd_id.clone(), kind.clone(), metadata));
    }

    let changed: Vec<Uuid> = write.iter().map(|(id, _)| *id).collect();
    // Two folders never share a place. A moved folder takes what sits under
    // its path, so a second folder at either end would be swept along with
    // it, now or on Undo: such a move changes nothing.
    let mut landing = BTreeSet::new();
    for (old, new) in &moved_folders {
        if !landing.insert(new.clone()) {
            return Err(Error::Taken);
        }
        if folder_at(&mut tx, &owner, &changed, new).await?
            || folder_at(&mut tx, &owner, &changed, old).await?
        {
            return Err(Error::Taken);
        }
    }

    // What was inside a moved folder moves with it.
    // A row inside two moved folders (one inside the other) moves once, with
    // the first, outer move.
    let mut moved: BTreeSet<Uuid> = changed.iter().copied().collect();
    let mut descendants = 0;
    for (old, new) in &moved_folders {
        let inside: Vec<(Uuid, Value)> = sqlx::query_as(&format!(
            "SELECT f.id, f.metadata FROM foreign_entity f \
             WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
             AND (f.foreign_entity_id LIKE 'file:%' OR f.foreign_entity_id LIKE 'folder:%') \
             AND f.id <> ALL($3) AND ({PATH} = $4 OR {PATH} LIKE $5) FOR UPDATE"
        ))
        .bind(SOURCE)
        .bind(&owner)
        .bind(&changed)
        .bind(old)
        .bind(format!("{}/%", literal(old)))
        .fetch_all(&mut *tx)
        .await
        .map_err(|_| Error::Failed)?;
        for (id, mut metadata) in inside {
            if !moved.insert(id) {
                continue;
            }
            let Some(path) = path_of(&metadata) else {
                continue;
            };
            let Some(rest) = path.strip_prefix(old.as_str()) else {
                continue;
            };
            set_local(&mut metadata, "path", &format!("{new}{rest}"));
            write.push((id, metadata));
            descendants += 1;
        }
    }

    for (folder, place, trash) in &trash_folders {
        let inside = trash_scope(&mut tx, &owner, folder, place, *trash).await?;
        for (id, mut metadata) in inside {
            if !moved.insert(id) {
                continue;
            }
            if *trash {
                set_flag(&mut metadata, "trashed", Some(Value::Bool(true)));
                set_flag(&mut metadata, "hidden", Some(Value::Bool(true)));
                set_flag(&mut metadata, "trashedWith", Some(Value::String(folder.clone())));
            } else {
                for key in ["trashed", "hidden", "trashedWith"] {
                    set_flag(&mut metadata, key, None);
                }
            }
            write.push((id, metadata));
            descendants += 1;
        }
    }

    let ids: Vec<Uuid> = write.iter().map(|(id, _)| *id).collect();
    let metas: Vec<String> = write.iter().map(|(_, m)| m.to_string()).collect();
    sqlx::query(
        "UPDATE foreign_entity f SET metadata = t.meta::jsonb, updated_at = NOW() \
         FROM UNNEST($1::uuid[], $2::text[]) AS t(id, meta) \
         WHERE f.id = t.id AND f.stored_for_id = $3 AND f.foreign_entity_source = $4",
    )
    .bind(&ids)
    .bind(&metas)
    .bind(&owner)
    .bind(SOURCE)
    .execute(&mut *tx)
    .await
    .map_err(|_| Error::Failed)?;
    tx.commit().await.map_err(|_| Error::Failed)?;

    Ok(Json(EditResponse {
        items: order
            .into_iter()
            .map(|(quewd_id, kind, metadata)| ItemResponse {
                metadata: sent(&kind, &metadata),
                quewd_id,
                kind,
            })
            .collect(),
        descendants,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewFolder {
    pub name: String,
    pub parent_folder_id: Option<String>,
}

#[tracing::instrument(skip_all)]
pub(crate) async fn new_folder_handler<
    S: McpConnectionsService,
    Auth: MacroAuthorizationService,
>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
    Json(request): Json<NewFolder>,
) -> Result<Json<ItemResponse>, Error> {
    let name = check_name(&request.name)?;
    let owner = user_key(&authorization);
    let path = match request.parent_folder_id.filter(|p| !p.is_empty()) {
        None => name.clone(),
        Some(parent) => {
            let metadata: Option<Value> = sqlx::query_scalar(
                "SELECT metadata FROM foreign_entity WHERE foreign_entity_source = $1 AND stored_for_id = $2 \
                 AND stored_for_auth_entity = 'user' AND foreign_entity_id = $3 \
                 AND COALESCE(metadata->'local'->>'hidden', '') <> 'true'",
            )
            .bind(SOURCE)
            .bind(&owner)
            .bind(foreign_id("folder", &parent))
            .fetch_optional(&state.db)
            .await
            .map_err(|_| Error::Failed)?;
            let seen = effective(&metadata.ok_or(Error::NotFound)?);
            let parent_path = seen["path"]
                .as_str()
                .or_else(|| seen["name"].as_str())
                .unwrap_or_default();
            if parent_path.is_empty() {
                name.clone()
            } else {
                format!("{parent_path}/{name}")
            }
        }
    };
    let mut tx = state.db.begin().await.map_err(|_| Error::Failed)?;
    // One edit or New folder at a time per person: two cannot both find a
    // place free and take it.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(format!("quewd-drive:{owner}"))
        .execute(&mut *tx)
        .await
        .map_err(|_| Error::Failed)?;
    if folder_at(&mut tx, &owner, &[], &path).await? {
        return Err(Error::Taken);
    }
    let quewd_id = format!("{APP_FOLDER_PREFIX}{}", Uuid::new_v4());
    let metadata = serde_json::json!({ "name": name, "path": path, "fileCount": 0 });
    sqlx::query(
        "INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) \
         VALUES ($1, $2, $3, $4, $5, 'user')",
    )
    .bind(link_id(&owner, "folder", &quewd_id))
    .bind(foreign_id("folder", &quewd_id))
    .bind(SOURCE)
    .bind(&metadata)
    .bind(&owner)
    .execute(&mut *tx)
    .await
    .map_err(|_| Error::Failed)?;
    tx.commit().await.map_err(|_| Error::Failed)?;
    Ok(Json(ItemResponse {
        quewd_id,
        kind: "folder".into(),
        metadata,
    }))
}

/// Whether one of the owner's folders, other than `except`, sits at `path`.
/// Locks it, so no second edit can take the place before this one commits.
async fn folder_at(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    owner: &str,
    except: &[Uuid],
    path: &str,
) -> Result<bool, Error> {
    let found: Option<Uuid> = sqlx::query_scalar(&format!(
        "SELECT f.id FROM foreign_entity f \
         WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
         AND f.foreign_entity_id LIKE 'folder:%' AND f.id <> ALL($3) AND {PATH} = $4 \
         AND COALESCE(f.metadata->'local'->>'hidden', '') <> 'true' LIMIT 1 FOR UPDATE"
    ))
    .bind(SOURCE)
    .bind(owner)
    .bind(except)
    .bind(path)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(found.is_some())
}

/// Marks an app-made folder hidden, or shown again (the mark goes).
fn set_hidden(metadata: &mut Value, hide: bool) {
    set_flag(metadata, "hidden", hide.then_some(Value::Bool(true)));
}

/// Sets the person's own mark `key` (starred, hidden, trashed...) on the row,
/// or removes it with `None`. Marks live under `local`, so a sync keeps them.
pub fn set_flag(metadata: &mut Value, key: &str, value: Option<Value>) {
    let Some(object) = metadata.as_object_mut() else {
        return;
    };
    let mut local = match object.remove(LOCAL) {
        Some(Value::Object(local)) => local,
        _ => Map::new(),
    };
    match value {
        Some(value) => {
            local.insert(key.to_owned(), value);
        }
        None => {
            local.remove(key);
        }
    }
    if !local.is_empty() {
        object.insert(LOCAL.to_owned(), Value::Object(local));
    }
}

/// The rows a folder takes into Trash (not already hidden: they stay as they
/// were), or out of it again (only those it took, marked `trashedWith`).
async fn trash_scope(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    owner: &str,
    folder: &str,
    place: &str,
    trash: bool,
) -> Result<Vec<(Uuid, Value)>, Error> {
    if !trash {
        return sqlx::query_as(
            "SELECT f.id, f.metadata FROM foreign_entity f \
             WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
             AND f.metadata->'local'->>'trashedWith' = $3 FOR UPDATE",
        )
        .bind(SOURCE)
        .bind(owner)
        .bind(folder)
        .fetch_all(&mut **tx)
        .await
        .map_err(|_| Error::Failed);
    }
    let not_hidden = "COALESCE(f.metadata->'local'->>'hidden', '') <> 'true'";
    let below: Vec<(Uuid, String)> = sqlx::query_as(&format!(
        "SELECT f.id, f.foreign_entity_id FROM foreign_entity f \
         WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
         AND f.foreign_entity_id LIKE 'folder:%' AND {not_hidden} AND {PATH} LIKE $3 FOR UPDATE"
    ))
    .bind(SOURCE)
    .bind(owner)
    .bind(format!("{}/%", literal(place)))
    .fetch_all(&mut **tx)
    .await
    .map_err(|_| Error::Failed)?;
    let mut folder_ids: Vec<String> = vec![folder.to_owned()];
    folder_ids.extend(below.iter().map(|(_, fid)| split(fid).1));
    let mut out: Vec<(Uuid, Value)> = sqlx::query_as(&format!(
        "SELECT f.id, f.metadata FROM foreign_entity f \
         WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
         AND ((f.foreign_entity_id LIKE 'file:%' \
               AND COALESCE(f.metadata->'local'->>'folderId', f.metadata->>'folderId') = ANY($3)) \
           OR f.id = ANY($4)) AND {not_hidden} FOR UPDATE"
    ))
    .bind(SOURCE)
    .bind(owner)
    .bind(&folder_ids)
    .bind(below.iter().map(|(id, _)| *id).collect::<Vec<_>>())
    .fetch_all(&mut **tx)
    .await
    .map_err(|_| Error::Failed)?;
    out.sort_by_key(|(id, _)| *id);
    Ok(out)
}

/// No file sits in the folder and no folder below it.
async fn folder_is_empty(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    owner: &str,
    quewd_id: &str,
    path: &str,
) -> Result<bool, Error> {
    let inside: Option<Uuid> = sqlx::query_scalar(&format!(
        "SELECT f.id FROM foreign_entity f \
         WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
         AND ((f.foreign_entity_id LIKE 'file:%' \
               AND COALESCE(f.metadata->'local'->>'folderId', f.metadata->>'folderId') = $3) \
           OR (f.foreign_entity_id LIKE 'folder:%' AND {PATH} LIKE $4)) LIMIT 1"
    ))
    .bind(SOURCE)
    .bind(owner)
    .bind(quewd_id)
    .bind(format!("{}/%", literal(path)))
    .fetch_optional(&mut **tx)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(inside.is_none())
}
