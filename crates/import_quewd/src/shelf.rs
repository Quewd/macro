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
/// ...and this many bytes in all. Bigger folders are downloaded in parts.
pub const ZIP_MAX_BYTES: u64 = 1024 * 1024 * 1024;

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

/// A zip entry name: the folder path and file name, one name per place.
pub fn entry_name(inside: &str, name: &str, taken: &mut BTreeSet<String>) -> String {
    let clean = |s: &str| s.replace(['\\', '\0'], "_");
    let base = if inside.is_empty() {
        clean(name)
    } else {
        format!("{}/{}", clean(inside), clean(name))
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
        .map(|c| if c.is_ascii_alphanumeric() || " -_.()".contains(c) { c } else { '_' })
        .collect();
    format!("{}.zip", ascii.trim())
}

/// The folder and everything below it as one zip. Stored, not compressed:
/// media is already. Written to a temporary file first so the size is known,
/// then streamed; refused above [`ZIP_MAX_FILES`] files or [`ZIP_MAX_BYTES`].
#[tracing::instrument(skip_all)]
pub(crate) async fn folder_zip_handler<S: McpConnectionsService, Auth: MacroAuthorizationService>(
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
    let files: Vec<FolderFile> = files
        .into_iter()
        .filter(|f| f.bucket.is_some() && f.key.is_some())
        .collect();
    if files.is_empty() {
        return Err(Error::Invalid("this folder has no files to download"));
    }
    if files.len() > ZIP_MAX_FILES || files.iter().map(|f| f.size).sum::<u64>() > ZIP_MAX_BYTES {
        return Err(Error::Invalid(
            "this folder is over 200 files or 1 GB: open a subfolder and download that",
        ));
    }

    let spool = tempfile::tempfile().map_err(|_| Error::Failed)?;
    let mut zip = zip::ZipWriter::new(spool);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Stored)
        .large_file(true);
    let mut taken = BTreeSet::new();
    for file in &files {
        let (Some(bucket), Some(key)) = (&file.bucket, &file.key) else {
            continue;
        };
        let Some(mut body) = media.object(bucket, key).await else {
            tracing::warn!("folder zip: a stored file could not be read");
            return Err(Error::Failed);
        };
        zip.start_file(entry_name(&file.inside, &file.name, &mut taken), options)
            .map_err(|_| Error::Failed)?;
        while let Some(chunk) = body.try_next().await.map_err(|_| Error::Failed)? {
            zip.write_all(&chunk).map_err(|_| Error::Failed)?;
        }
    }
    let mut spool = zip.finish().map_err(|_| Error::Failed)?;
    let length = spool.metadata().map_err(|_| Error::Failed)?.len();
    std::io::Seek::rewind(&mut spool).map_err(|_| Error::Failed)?;
    let stream = ReaderStream::new(tokio::fs::File::from_std(spool));
    let mut response = Response::new(Body::from_stream(stream));
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/zip"));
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
