//! Built-in iQ tools over the signed-in person's own imported library.
//!
//! Both tools read the person's link rows (`foreign_entity`, source `quewd`,
//! filed under their own user id) and nothing else, so they work for every
//! account without a quewd.com connection. The server never writes.
//!
//! - `ListLibraryItems`: the folders and files in a folder, or a name search.
//! - `ReadLibraryFile`: a file's text (plain text, Word, PDF) or, for images,
//!   video, audio and anything unreadable, its details and a short-lived link.

use crate::ids::{SOURCE, effective, foreign_id};
use crate::media::MediaSigner;
use ai_toolset::{
    AsyncTool, AsyncToolCollection, RequestContext, ServiceContext, ToolAnnotated, ToolAnnotations,
    ToolCallError, ToolResult,
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::PgPool;
use std::io::Read as _;
use std::time::Duration;

/// Entries returned per list (folders and files each).
const LIST_LIMIT: i64 = 100;
/// Characters of text returned when the caller does not ask for more.
const DEFAULT_CHARS: usize = 20_000;
/// The most characters one read returns.
const MAX_CHARS: usize = 60_000;
/// Files larger than this are not downloaded for text extraction.
const MAX_DOWNLOAD_BYTES: u64 = 25 * 1024 * 1024;
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Clone)]
pub struct LibraryToolContext {
    pub db: PgPool,
    /// Signs the stored copy. `None` when R2 is not configured on this host.
    pub media: Option<MediaSigner>,
    http: reqwest::Client,
}

impl LibraryToolContext {
    pub fn new(db: PgPool, media: Option<MediaSigner>) -> Self {
        Self {
            db,
            media,
            http: reqwest::Client::builder()
                .timeout(DOWNLOAD_TIMEOUT)
                .build()
                .unwrap_or_default(),
        }
    }
}

pub fn library_toolset() -> AsyncToolCollection<LibraryToolContext> {
    AsyncToolCollection::new()
        .add_tool::<ListLibraryItems, LibraryToolContext>()
        .add_tool::<ReadLibraryFile, LibraryToolContext>()
}

fn failed(description: &str, error: impl Into<anyhow::Error>) -> ToolCallError {
    ToolCallError {
        description: description.to_owned(),
        internal_error: error.into(),
    }
}

fn refused(description: impl Into<String>) -> ToolCallError {
    let description = description.into();
    ToolCallError {
        internal_error: anyhow::anyhow!(description.clone()),
        description,
    }
}

// ---------------------------------------------------------------- list

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "ListLibraryItems",
    description = "List what is in the person's Quewd Assets library: the folders and files directly inside one folder, or every folder and file whose name contains a word. With no arguments it lists the top level. Use it to look inside a folder, then ReadLibraryFile to open a file. Returns ids, names, types and sizes only; it never returns file contents."
)]
pub struct ListLibraryItems {
    #[schemars(
        description = "The id of the folder to look inside, from an earlier ListLibraryItems result or from the user's request. Leave empty for the top level."
    )]
    pub folder_id: Option<String>,
    #[schemars(
        description = "Only items whose name contains this text. Without folderId this searches the whole library."
    )]
    pub name_contains: Option<String>,
}

impl ToolAnnotated for ListLibraryItems {
    const ANNOTATIONS: ToolAnnotations = ToolAnnotations::read_only("List library items");
}

#[derive(Debug, Serialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LibraryFolder {
    pub id: String,
    pub name: String,
    pub path: String,
}

#[derive(Debug, Serialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LibraryFileEntry {
    pub id: String,
    pub name: String,
    /// video, image, audio or document.
    pub kind: String,
    pub mime: Option<String>,
    pub size_bytes: Option<u64>,
}

#[derive(Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ListLibraryItemsResponse {
    /// The folder that was listed. Empty at the top level or for a name search.
    pub folder: Option<LibraryFolder>,
    pub folders: Vec<LibraryFolder>,
    pub files: Vec<LibraryFileEntry>,
    /// True when more items matched than are listed here: narrow with nameContains.
    pub truncated: bool,
    /// Said when the library has nothing to list.
    pub note: Option<String>,
}

type Row = (String, Value);

const HIDDEN: &str = "COALESCE(f.metadata->'local'->>'hidden', '') <> 'true'";
const NAME: &str = "COALESCE(f.metadata->'local'->>'name', f.metadata->>'name')";
const PATH: &str = "COALESCE(f.metadata->'local'->>'path', f.metadata->>'path')";
const FOLDER_OF: &str = "COALESCE(f.metadata->'local'->>'folderId', f.metadata->>'folderId')";

/// `text` as a LIKE pattern that matches it literally anywhere.
fn contains_pattern(text: &str) -> String {
    let mut out = String::from("%");
    for c in text.chars() {
        if matches!(c, '%' | '_' | '\\') {
            out.push('\\');
        }
        out.push(c);
    }
    out.push('%');
    out
}

fn split(foreign_id: &str) -> &str {
    foreign_id
        .split_once(':')
        .map(|(_, id)| id)
        .unwrap_or(foreign_id)
}

fn folder_entry((fid, metadata): &Row) -> LibraryFolder {
    let seen = effective(metadata);
    let name = seen["name"].as_str().unwrap_or_default().to_owned();
    LibraryFolder {
        id: split(fid).to_owned(),
        path: seen["path"].as_str().unwrap_or(&name).to_owned(),
        name,
    }
}

fn file_entry((fid, metadata): &Row) -> LibraryFileEntry {
    let seen = effective(metadata);
    LibraryFileEntry {
        id: split(fid).to_owned(),
        name: seen["name"].as_str().unwrap_or_default().to_owned(),
        kind: seen["type"].as_str().unwrap_or("document").to_owned(),
        mime: seen["mime"].as_str().map(str::to_owned),
        size_bytes: seen["size"].as_u64(),
    }
}

/// One of the person's own link rows, hidden ones excluded.
async fn find_row(
    db: &PgPool,
    owner: &str,
    kind: &str,
    id: &str,
) -> Result<Option<Value>, sqlx::Error> {
    sqlx::query_scalar(&format!(
        "SELECT f.metadata FROM foreign_entity f WHERE f.foreign_entity_source = $1 \
         AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
         AND f.foreign_entity_id = $3 AND {HIDDEN}"
    ))
    .bind(SOURCE)
    .bind(owner)
    .bind(foreign_id(kind, id))
    .fetch_optional(db)
    .await
}

pub async fn list_items(
    db: &PgPool,
    owner: &str,
    folder_id: Option<&str>,
    name_contains: Option<&str>,
) -> ToolResult<ListLibraryItemsResponse> {
    let folder_id = folder_id.map(str::trim).filter(|f| !f.is_empty());
    let needle = name_contains
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .map(contains_pattern);

    let mut folder = None;
    let mut parent_path: Option<String> = None;
    if let Some(id) = folder_id {
        let metadata = find_row(db, owner, "folder", id)
            .await
            .map_err(|e| failed("the library could not be read", e))?
            .ok_or_else(|| {
                refused("No folder with that id in this library. List the top level to find the right id.")
            })?;
        let entry = folder_entry(&(foreign_id("folder", id), metadata));
        parent_path = Some(entry.path.clone());
        folder = Some(entry);
    }

    // Folders: the ones directly inside the listed folder (or the top level),
    // or every name match when searching the whole library.
    let search_all = folder_id.is_none() && needle.is_some();
    let folders: Vec<Row> = sqlx::query_as(&format!(
        "SELECT f.foreign_entity_id, f.metadata FROM foreign_entity f \
         WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
         AND f.foreign_entity_id LIKE 'folder:%' AND {HIDDEN} \
         AND ($5 OR ( \
              ($3::text IS NULL AND position('/' in {PATH}) = 0) \
           OR ($3::text IS NOT NULL AND left({PATH}, length($3) + 1) = $3 || '/' \
               AND position('/' in substr({PATH}, length($3) + 2)) = 0))) \
         AND ($4::text IS NULL OR {NAME} ILIKE $4) \
         ORDER BY {PATH} LIMIT {limit}",
        limit = LIST_LIMIT + 1
    ))
    .bind(SOURCE)
    .bind(owner)
    .bind(parent_path.as_deref())
    .bind(needle.as_deref())
    .bind(search_all)
    .fetch_all(db)
    .await
    .map_err(|e| failed("the library could not be read", e))?;

    // Files: in the listed folder; at the top level, the ones in no (listed)
    // folder; or every name match when searching the whole library.
    let files: Vec<Row> = sqlx::query_as(&format!(
        "SELECT f.foreign_entity_id, f.metadata FROM foreign_entity f \
         WHERE f.foreign_entity_source = $1 AND f.stored_for_id = $2 AND f.stored_for_auth_entity = 'user' \
         AND f.foreign_entity_id LIKE 'file:%' AND {HIDDEN} \
         AND ($5 OR ( \
              ($3::text IS NOT NULL AND {FOLDER_OF} = $3) \
           OR ($3::text IS NULL AND NOT EXISTS ( \
                SELECT 1 FROM foreign_entity d \
                WHERE d.foreign_entity_source = $1 AND d.stored_for_id = $2 AND d.stored_for_auth_entity = 'user' \
                AND d.foreign_entity_id = 'folder:' || {FOLDER_OF})))) \
         AND ($4::text IS NULL OR {NAME} ILIKE $4) \
         ORDER BY {NAME} LIMIT {limit}",
        limit = LIST_LIMIT + 1
    ))
    .bind(SOURCE)
    .bind(owner)
    .bind(folder_id)
    .bind(needle.as_deref())
    .bind(search_all)
    .fetch_all(db)
    .await
    .map_err(|e| failed("the library could not be read", e))?;

    let truncated = folders.len() as i64 > LIST_LIMIT || files.len() as i64 > LIST_LIMIT;
    let folders: Vec<LibraryFolder> = folders
        .iter()
        .take(LIST_LIMIT as usize)
        .map(folder_entry)
        .collect();
    let files: Vec<LibraryFileEntry> = files
        .iter()
        .take(LIST_LIMIT as usize)
        .map(file_entry)
        .collect();
    let note = if folders.is_empty() && files.is_empty() {
        Some(if needle.is_some() {
            "Nothing in the library has a name containing that text.".to_owned()
        } else if folder.is_some() {
            "This folder is empty.".to_owned()
        } else {
            "The library has no items yet. Files appear here after Quewd is connected and imported."
                .to_owned()
        })
    } else {
        None
    };
    Ok(ListLibraryItemsResponse {
        folder,
        folders,
        files,
        truncated,
        note,
    })
}

#[async_trait::async_trait]
impl AsyncTool<LibraryToolContext> for ListLibraryItems {
    type Output = ListLibraryItemsResponse;

    async fn call(
        &self,
        ctx: ServiceContext<LibraryToolContext>,
        req: RequestContext,
    ) -> ToolResult<Self::Output> {
        list_items(
            &ctx.db,
            req.user_id.as_ref(),
            self.folder_id.as_deref(),
            self.name_contains.as_deref(),
        )
        .await
    }
}

// ---------------------------------------------------------------- read

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(
    title = "ReadLibraryFile",
    description = "Read a file from the person's Quewd Assets library. Text files, Word documents and PDFs come back as text. Images, video and audio come back as details plus a short-lived link (the link works for about an hour); you cannot see inside them, so describe only what the details say. Use ListLibraryItems first to get the file id."
)]
pub struct ReadLibraryFile {
    #[schemars(description = "The file id from ListLibraryItems.")]
    pub file_id: String,
    #[schemars(
        description = "The most characters of text to return. Defaults to 20000, at most 60000. The answer says when the text was cut."
    )]
    pub max_chars: Option<u32>,
}

impl ToolAnnotated for ReadLibraryFile {
    const ANNOTATIONS: ToolAnnotations = ToolAnnotations::read_only("Read library file");
}

#[derive(Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ReadLibraryFileResponse {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub mime: Option<String>,
    pub size_bytes: Option<u64>,
    /// The folder path the file is in, when it has one.
    pub folder_path: Option<String>,
    /// The file's text. Empty for images, video, audio and unreadable files.
    pub text: Option<String>,
    /// Characters in the whole text, when it was cut short.
    pub total_chars: Option<usize>,
    pub truncated: bool,
    /// Short-lived signed link to the stored copy.
    pub url: Option<String>,
    /// Why there is no text, or what to do next.
    pub note: Option<String>,
}

/// How a file's bytes become text.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Reader {
    Text,
    Word,
    Pdf,
    /// Images, video, audio: the details and the link are the answer.
    Media,
    Unsupported,
}

pub fn reader_for(kind: &str, mime: Option<&str>, name: &str) -> Reader {
    let mime = mime.unwrap_or_default().to_ascii_lowercase();
    let ext = name
        .rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default();
    if matches!(kind, "image" | "video" | "audio")
        || mime.starts_with("image/")
        || mime.starts_with("video/")
        || mime.starts_with("audio/")
    {
        return Reader::Media;
    }
    if mime == "application/pdf" || ext == "pdf" {
        return Reader::Pdf;
    }
    if mime == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        || ext == "docx"
    {
        return Reader::Word;
    }
    let text_mime = mime.starts_with("text/")
        || matches!(
            mime.as_str(),
            "application/json" | "application/xml" | "application/x-yaml" | "application/csv"
        );
    let text_ext = matches!(
        ext.as_str(),
        "txt"
            | "md"
            | "markdown"
            | "csv"
            | "tsv"
            | "json"
            | "xml"
            | "yaml"
            | "yml"
            | "html"
            | "htm"
            | "srt"
            | "vtt"
            | "log"
            | "rtf"
    );
    if text_mime || text_ext {
        Reader::Text
    } else {
        Reader::Unsupported
    }
}

/// Plain text out of the XML of a Word body: paragraphs and tabs kept, tags dropped.
pub fn word_xml_text(xml: &str) -> String {
    let mut out = String::new();
    let mut rest = xml;
    while let Some(open) = rest.find('<') {
        out.push_str(&rest[..open]);
        let Some(close) = rest[open..].find('>') else {
            break;
        };
        let tag = &rest[open + 1..open + close];
        let name = tag
            .trim_start_matches('/')
            .split([' ', '/'])
            .next()
            .unwrap_or("");
        let closing = tag.starts_with('/');
        match (name, closing) {
            ("w:p", true) | ("w:br", false) => out.push('\n'),
            ("w:tab", false) => out.push('\t'),
            _ => {}
        }
        rest = &rest[open + close + 1..];
    }
    out.push_str(rest);
    decode_entities(&out)
}

fn decode_entities(text: &str) -> String {
    text.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

/// The `html`/`htm` tags dropped so iQ reads the words.
fn strip_html(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    for c in html.chars() {
        match c {
            '<' => in_tag = true,
            '>' if in_tag => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(c),
            _ => {}
        }
    }
    decode_entities(&out)
}

fn docx_text(bytes: &[u8]) -> Result<String, String> {
    let mut archive =
        zip_inflate::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let mut file = archive
        .by_name("word/document.xml")
        .map_err(|e| e.to_string())?;
    let mut xml = String::new();
    file.read_to_string(&mut xml).map_err(|e| e.to_string())?;
    Ok(word_xml_text(&xml))
}

#[cfg(feature = "pdf")]
fn pdf_text(bytes: Vec<u8>) -> Result<Option<String>, String> {
    use pdfium_render::prelude::Pdfium;
    let library = Pdfium::bind_to_library(Pdfium::pdfium_platform_library_name_at_path(
        "./pdfium-lib/linux",
    ))
    .map_err(|e| format!("the PDF reader is not installed on this server: {e}"))?;
    let pdfium = Pdfium::new(library);
    let Ok(document) = pdfium.load_pdf_from_byte_vec(bytes, None) else {
        // Password-protected, corrupt or unsupported: fails the same way every time.
        return Ok(None);
    };
    let pages: Vec<String> = document
        .pages()
        .iter()
        .filter_map(|page| page.text().ok().map(|t| t.to_string()))
        .collect();
    Ok(Some(pages.join("\n\n")))
}

#[cfg(not(feature = "pdf"))]
fn pdf_text(_bytes: Vec<u8>) -> Result<Option<String>, String> {
    Err("this server was built without the PDF reader".to_owned())
}

/// `text` cut to `max` characters on a character boundary, with the full length if cut.
pub fn clip(text: String, max: usize) -> (String, Option<usize>) {
    let total = text.chars().count();
    if total <= max {
        return (text, None);
    }
    (text.chars().take(max).collect(), Some(total))
}

async fn download(http: &reqwest::Client, url: &str) -> Result<Vec<u8>, String> {
    let response = http
        .get(url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.without_url().to_string())?;
    Ok(response
        .bytes()
        .await
        .map_err(|e| e.without_url().to_string())?
        .to_vec())
}

pub async fn read_file(
    ctx: &LibraryToolContext,
    owner: &str,
    file_id: &str,
    max_chars: Option<u32>,
) -> ToolResult<ReadLibraryFileResponse> {
    let file_id = file_id.trim();
    let metadata = find_row(&ctx.db, owner, "file", file_id)
        .await
        .map_err(|e| failed("the library could not be read", e))?
        .ok_or_else(|| {
            refused("No file with that id in this library. Use ListLibraryItems to find it.")
        })?;
    let seen = effective(&metadata);
    let name = seen["name"].as_str().unwrap_or_default().to_owned();
    let kind = seen["type"].as_str().unwrap_or("document").to_owned();
    let mime = seen["mime"].as_str().map(str::to_owned);
    let size = seen["size"].as_u64();

    let folder_path = match seen["folderId"].as_str() {
        Some(folder) => find_row(&ctx.db, owner, "folder", folder)
            .await
            .ok()
            .flatten()
            .and_then(|m| effective(&m)["path"].as_str().map(str::to_owned)),
        None => None,
    };

    let url = match &ctx.media {
        Some(media) => media.sign_row(&metadata).await,
        None => None,
    };
    let mut response = ReadLibraryFileResponse {
        id: file_id.to_owned(),
        name: name.clone(),
        kind: kind.clone(),
        mime: mime.clone(),
        size_bytes: size,
        folder_path,
        text: None,
        total_chars: None,
        truncated: false,
        url,
        note: None,
    };

    let reader = reader_for(&kind, mime.as_deref(), &name);
    match reader {
        Reader::Media => {
            response.note = Some(format!(
                "This is {} {kind} file; its contents are not readable as text. Use the details above and the link.",
                if kind == "image" { "an" } else { "a" }
            ));
            return Ok(response);
        }
        Reader::Unsupported => {
            response.note = Some(
                "This file type cannot be read as text. Use the details above and the link."
                    .to_owned(),
            );
            return Ok(response);
        }
        Reader::Text | Reader::Word | Reader::Pdf => {}
    }
    let Some(url) = response.url.clone() else {
        response.note = Some("This file has no stored copy that can be read.".to_owned());
        return Ok(response);
    };
    if size.is_some_and(|s| s > MAX_DOWNLOAD_BYTES) {
        response.note = Some(format!(
            "This file is larger than {} MB, too big to read here. Use the link.",
            MAX_DOWNLOAD_BYTES / 1024 / 1024
        ));
        return Ok(response);
    }
    let bytes = match download(&ctx.http, &url).await {
        Ok(bytes) => bytes,
        Err(error) => {
            tracing::warn!(%error, "library file download failed");
            response.note = Some(
                "The stored copy could not be fetched right now. Try again shortly.".to_owned(),
            );
            return Ok(response);
        }
    };
    let extracted: Result<Option<String>, String> = match reader {
        Reader::Text => {
            let text = String::from_utf8_lossy(&bytes).into_owned();
            let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase());
            Ok(Some(match ext.as_deref() {
                Some("html" | "htm") => strip_html(&text),
                _ => text,
            }))
        }
        Reader::Word => docx_text(&bytes).map(Some),
        Reader::Pdf => tokio::task::spawn_blocking(move || pdf_text(bytes))
            .await
            .unwrap_or_else(|e| Err(e.to_string())),
        Reader::Media | Reader::Unsupported => Ok(None),
    };
    match extracted {
        Ok(Some(text)) if text.trim().is_empty() => {
            response.note = Some(
                "The file has no extractable text (it may be scanned images). Use the link."
                    .to_owned(),
            );
        }
        Ok(Some(text)) => {
            let max = (max_chars.unwrap_or(DEFAULT_CHARS as u32) as usize).clamp(1, MAX_CHARS);
            let (text, total) = clip(text, max);
            response.truncated = total.is_some();
            response.total_chars = total;
            if response.truncated {
                response.note = Some(format!(
                    "Text cut at {max} characters; ask again with a larger maxChars (up to {MAX_CHARS}) for more."
                ));
            }
            response.text = Some(text);
        }
        Ok(None) => {
            response.note = Some(
                "This file could not be opened (it may be password-protected or damaged). Use the link."
                    .to_owned(),
            );
        }
        Err(error) => {
            tracing::warn!(%error, "library file text extraction failed");
            response.note =
                Some("The text could not be extracted from this file. Use the link.".to_owned());
        }
    }
    Ok(response)
}

#[async_trait::async_trait]
impl AsyncTool<LibraryToolContext> for ReadLibraryFile {
    type Output = ReadLibraryFileResponse;

    async fn call(
        &self,
        ctx: ServiceContext<LibraryToolContext>,
        req: RequestContext,
    ) -> ToolResult<Self::Output> {
        read_file(&ctx, req.user_id.as_ref(), &self.file_id, self.max_chars).await
    }
}

#[cfg(test)]
mod test;
