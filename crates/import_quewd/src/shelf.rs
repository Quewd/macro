//! Starred and Trash lists over the person's imported library, and a folder
//! as one zip. Only the caller's own rows are read. Trash only hides rows (see
//! `drive.rs`); nothing is deleted here or on quewd.com.

use crate::drive::literal;
use crate::ids::{SOURCE, effective, foreign_id};
use crate::inbound::{Error, FILE_FIELDS_NOT_SENT, ItemResponse, QuewdRouterState, user_key};
use axum::{
    Json,
    body::Body,
    extract::{Query, State},
    http::{HeaderValue, header},
    response::{IntoResponse, Response},
};
use connectors::McpConnectionsService;
use quewd_authorization::{MacroAuthorizationExtractor, MacroAuthorizationService, UserOrInternal};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::io::Write as _;
use tokio_util::io::ReaderStream;

/// Rows one Starred or Trash answer holds.
const SHELF_LIMIT: i64 = 5000;
/// A folder zip holds at most this many files...
pub const ZIP_MAX_FILES: usize = 200;
/// ...and this many bytes in all (500 MB). Bigger folders are downloaded in parts.
pub const ZIP_MAX_BYTES: u64 = 500 * 1024 * 1024;

const NAME: &str = "COALESCE(f.metadata->'local'->>'name', f.metadata->>'name', '')";
const PATH: &str = "COALESCE(f.metadata->'local'->>'path', f.metadata->>'path', '')";
const FOLDER_OF: &str = "COALESCE(f.metadata->'local'->>'folderId', f.metadata->>'folderId')";

#[derive(Serialize)]
pub struct ShelfResponse {
    pub items: Vec<ItemResponse>,
}

fn split(fid: &str) -> (String, String) {
    match fid.split_once(':') {
        Some((kind, id)) => (kind.to_owned(), id.to_owned()),
        None => (String::new(), fid.to_owned()),
    }
}

async fn shelf<S, Auth>(
    state: &QuewdRouterState<S, Auth>,
    owner: &str,
    condition: &str,
) -> Result<Json<ShelfResponse>, Error> {
    let not_sent: Vec<String> = FILE_FIELDS_NOT_SENT.iter().map(|f| f.to_string()).collect();
    let rows: Vec<(String, Value)> = sqlx::query_as(&format!(
        "SELECT f.foreign_entity_id, CASE WHEN jsonb_typeof(f.metadata) = 'object' \
           THEN (f.metadata - $3::text[]) || jsonb_build_object('importedAt', f.created_at) ELSE f.metadata END \
         FROM foreign_entity f \
         WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
         AND (f.foreign_entity_id LIKE 'file:%' OR f.foreign_entity_id LIKE 'folder:%') AND {condition} \
         ORDER BY {NAME} LIMIT {SHELF_LIMIT}"
    ))
    .bind(SOURCE)
    .bind(owner)
    .bind(&not_sent)
    .fetch_all(&state.db)
    .await
    .map_err(|_| Error::Failed)?;
    Ok(Json(ShelfResponse {
        items: rows
            .into_iter()
            .map(|(fid, metadata)| {
                let (kind, quewd_id) = split(&fid);
                ItemResponse {
                    quewd_id,
                    kind,
                    metadata: effective(&metadata),
                }
            })
            .collect(),
    }))
}

/// The person's starred files and folders.
#[tracing::instrument(skip_all)]
pub(crate) async fn starred_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
) -> Result<Json<ShelfResponse>, Error> {
    shelf(
        &state,
        &user_key(&authorization),
        "COALESCE(f.metadata->'local'->>'starred', '') = 'true' \
         AND COALESCE(f.metadata->'local'->>'hidden', '') <> 'true'",
    )
    .await
}

/// What the person moved to Trash: the items they chose, not what a trashed
/// folder took with it.
#[tracing::instrument(skip_all)]
pub(crate) async fn trash_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
) -> Result<Json<ShelfResponse>, Error> {
    shelf(
        &state,
        &user_key(&authorization),
        "COALESCE(f.metadata->'local'->>'trashed', '') = 'true' \
         AND f.metadata->'local'->>'trashedWith' IS NULL",
    )
    .await
}

/// One file of a folder, with where it sits inside it.
pub struct FolderFile {
    pub id: String,
    pub name: String,
    /// Folder names from the shared folder down, `a/b`; empty at its top.
    pub inside: String,
    pub bucket: Option<String>,
    pub key: Option<String>,
    pub size: u64,
}

/// The files in one of the caller's folders and every folder below it, in
/// name order. `None` when the folder is not theirs (or is in Trash).
pub(crate) async fn folder_files(
    db: &sqlx::PgPool,
    owner: &str,
    folder_id: &str,
) -> Result<Option<(String, Vec<FolderFile>)>, Error> {
    let not_hidden = "COALESCE(f.metadata->'local'->>'hidden', '') <> 'true'";
    let top: Option<(String, String)> = sqlx::query_as(&format!(
        "SELECT {NAME}, {PATH} FROM foreign_entity f \
         WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
         AND f.foreign_entity_id = $3 AND {not_hidden}"
    ))
    .bind(SOURCE)
    .bind(owner)
    .bind(foreign_id("folder", folder_id))
    .fetch_optional(db)
    .await
    .map_err(|_| Error::Failed)?;
    let Some((name, path)) = top else {
        return Ok(None);
    };
    let below: Vec<(String, String)> = sqlx::query_as(&format!(
        "SELECT f.foreign_entity_id, {PATH} FROM foreign_entity f \
         WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
         AND f.foreign_entity_id LIKE 'folder:%' AND {not_hidden} AND {PATH} LIKE $3"
    ))
    .bind(SOURCE)
    .bind(owner)
    .bind(format!("{}/%", literal(&path)))
    .fetch_all(db)
    .await
    .map_err(|_| Error::Failed)?;
    // Folder id -> its path under the shared folder.
    let mut inside_of: BTreeMap<String, String> = BTreeMap::new();
    inside_of.insert(folder_id.to_owned(), String::new());
    for (fid, below_path) in &below {
        let rest = below_path
            .strip_prefix(&path)
            .unwrap_or(below_path)
            .trim_start_matches('/');
        inside_of.insert(split(fid).1, rest.to_owned());
    }
    let ids: Vec<String> = inside_of.keys().cloned().collect();
    let rows: Vec<(String, Value)> = sqlx::query_as(&format!(
        "SELECT f.foreign_entity_id, f.metadata FROM foreign_entity f \
         WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
         AND f.foreign_entity_id LIKE 'file:%' AND {not_hidden} AND {FOLDER_OF} = ANY($3) \
         ORDER BY {NAME}, f.foreign_entity_id"
    ))
    .bind(SOURCE)
    .bind(owner)
    .bind(&ids)
    .fetch_all(db)
    .await
    .map_err(|_| Error::Failed)?;
    let files = rows
        .into_iter()
        .map(|(fid, raw)| {
            let seen = effective(&raw);
            let folder = seen["folderId"].as_str().unwrap_or_default();
            FolderFile {
                id: split(&fid).1,
                name: seen["name"].as_str().unwrap_or_default().to_owned(),
                inside: inside_of.get(folder).cloned().unwrap_or_default(),
                bucket: raw["bucket"].as_str().map(str::to_owned),
                key: raw["key"].as_str().map(str::to_owned),
                size: seen["size"].as_u64().unwrap_or(0),
            }
        })
        .collect();
    Ok(Some((name, files)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipQuery {
    pub folder_id: String,
}

/// One file name as a single path part: never a separator, never `.` or `..`.
fn clean_name(name: &str) -> String {
    let name = name.replace(['\\', '\0', '/'], "_");
    if name.is_empty() || name == "." || name == ".." {
        "_".to_owned()
    } else {
        name
    }
}

/// A folder path inside the zip: parts only, so it can never climb out
/// (no empty part, no `.`, no `..`, no leading `/`).
fn clean_dir(path: &str) -> String {
    path.split('/')
        .filter(|part| !part.is_empty() && *part != "." && *part != "..")
        .map(|part| part.replace(['\\', '\0'], "_"))
        .collect::<Vec<_>>()
        .join("/")
}

/// A zip entry name: the folder path and file name, one name per place.
pub fn entry_name(inside: &str, name: &str, taken: &mut BTreeSet<String>) -> String {
    let dir = clean_dir(inside);
    let name = clean_name(name);
    let base = if dir.is_empty() {
        name
    } else {
        format!("{dir}/{name}")
    };
    let mut candidate = base.clone();
    let mut n = 2;
    while !taken.insert(candidate.to_lowercase()) {
        candidate = match base.rsplit_once('.') {
            Some((stem, ext)) if !stem.is_empty() && !stem.ends_with('/') => {
                format!("{stem} ({n}).{ext}")
            }
            _ => format!("{base} ({n})"),
        };
        n += 1;
    }
    candidate
}

/// A header-safe download name.
fn header_name(name: &str) -> String {
    let ascii: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || " -_.()".contains(c) {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!("{}.zip", ascii.trim())
}

/// Zips being made at once, so a few big folders cannot starve the service.
static ZIPS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(4);
/// Bytes buffered before one blocking write into the zip file.
const WRITE_BATCH: usize = 1024 * 1024;

type Spool = std::sync::Arc<std::sync::Mutex<Option<zip::ZipWriter<std::fs::File>>>>;

/// Runs one blocking zip write off the async threads.
async fn blocking(
    zip: &Spool,
    work: impl FnOnce(&mut zip::ZipWriter<std::fs::File>) -> std::io::Result<()> + Send + 'static,
) -> Result<(), Error> {
    let zip = zip.clone();
    tokio::task::spawn_blocking(move || {
        let mut guard = zip.lock().map_err(|_| std::io::Error::other("zip lock"))?;
        let writer = guard
            .as_mut()
            .ok_or_else(|| std::io::Error::other("zip closed"))?;
        work(writer)
    })
    .await
    .map_err(|_| Error::Failed)?
    .map_err(|_| Error::Failed)
}

/// The folder and everything below it as one zip. Stored, not compressed:
/// media is already. Written to a temporary file first so the size is known,
/// then streamed; refused above [`ZIP_MAX_FILES`] files or [`ZIP_MAX_BYTES`]
/// (answered 413), by the listed sizes and again by the bytes really read.
/// A file that cannot be read is left out and named in `SKIPPED.txt` inside
/// the zip; the zip fails only when nothing could be read.
#[tracing::instrument(skip_all)]
pub(crate) async fn folder_zip_handler<
    S: McpConnectionsService,
    Auth: MacroAuthorizationService,
>(
    State(state): State<QuewdRouterState<S, Auth>>,
    authorization: MacroAuthorizationExtractor<Auth, UserOrInternal>,
    Query(q): Query<ZipQuery>,
) -> Result<Response, Error> {
    let owner = user_key(&authorization);
    let Some((folder_name, files)) = folder_files(&state.db, &owner, &q.folder_id).await? else {
        return Err(Error::NotFound);
    };
    let Some(media) = state.media.clone() else {
        return Err(Error::NotStored);
    };
    let mut skipped: Vec<String> = Vec::new();
    let mut readable: Vec<FolderFile> = Vec::new();
    for file in files {
        if file.bucket.is_some() && file.key.is_some() {
            readable.push(file);
        } else {
            skipped.push(file.name);
        }
    }
    let files = readable;
    if files.is_empty() {
        return Err(Error::Invalid("this folder has no files to download"));
    }
    if files.len() > ZIP_MAX_FILES || files.iter().map(|f| f.size).sum::<u64>() > ZIP_MAX_BYTES {
        return Err(Error::TooBig);
    }
    let Ok(_permit) = ZIPS.try_acquire() else {
        return Err(Error::Busy);
    };

    let spool = tempfile::tempfile().map_err(|_| Error::Failed)?;
    let zip: Spool = std::sync::Arc::new(std::sync::Mutex::new(Some(zip::ZipWriter::new(spool))));
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Stored)
        .large_file(true);
    let mut taken = BTreeSet::new();
    let mut total: u64 = 0;
    let mut written = 0usize;
    for file in &files {
        let (Some(bucket), Some(key)) = (&file.bucket, &file.key) else {
            continue;
        };
        let Some(mut body) = media.object(bucket, key).await else {
            tracing::warn!("folder zip: a stored file could not be read");
            skipped.push(file.name.clone());
            continue;
        };
        let entry = entry_name(&file.inside, &file.name, &mut taken);
        blocking(&zip, move |z| {
            z.start_file(entry, options).map_err(std::io::Error::other)
        })
        .await?;
        let mut batch: Vec<u8> = Vec::with_capacity(WRITE_BATCH);
        loop {
            let chunk = body.try_next().await.map_err(|_| Error::Failed)?;
            let done = chunk.is_none();
            if let Some(chunk) = chunk {
                total += chunk.len() as u64;
                if total > ZIP_MAX_BYTES {
                    return Err(Error::TooBig);
                }
                batch.extend_from_slice(&chunk);
            }
            if batch.len() >= WRITE_BATCH || (done && !batch.is_empty()) {
                let data = std::mem::take(&mut batch);
                blocking(&zip, move |z| z.write_all(&data)).await?;
            }
            if done {
                break;
            }
        }
        written += 1;
    }
    if written == 0 {
        return Err(Error::Failed);
    }
    if !skipped.is_empty() {
        let note = format!(
            "These files could not be added to this zip:\n{}\n",
            skipped.join("\n")
        );
        blocking(&zip, move |z| {
            z.start_file("SKIPPED.txt", options)
                .map_err(std::io::Error::other)?;
            z.write_all(note.as_bytes())
        })
        .await?;
    }
    let spool = {
        let zip = zip.clone();
        tokio::task::spawn_blocking(move || {
            let mut guard = zip.lock().map_err(|_| std::io::Error::other("zip lock"))?;
            let writer = guard
                .take()
                .ok_or_else(|| std::io::Error::other("zip closed"))?;
            let mut file = writer.finish().map_err(std::io::Error::other)?;
            let length = file.metadata()?.len();
            std::io::Seek::rewind(&mut file)?;
            Ok::<_, std::io::Error>((file, length))
        })
        .await
        .map_err(|_| Error::Failed)?
        .map_err(|_| Error::Failed)?
    };
    let (spool, length) = spool;
    let stream = ReaderStream::new(tokio::fs::File::from_std(spool));
    let mut response = Response::new(Body::from_stream(stream));
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    headers.insert(header::CONTENT_LENGTH, HeaderValue::from(length));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    if let Ok(value) = HeaderValue::from_str(&format!(
        "attachment; filename=\"{}\"",
        header_name(&folder_name)
    )) {
        headers.insert(header::CONTENT_DISPOSITION, value);
    }
    Ok(response.into_response())
}

#[cfg(test)]
mod test;
