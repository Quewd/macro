//! Typed views of quewd.com tool answers. Tolerant of extra fields.

use serde_json::Value;

fn s(v: &Value, keys: &[&str]) -> Option<String> {
    keys.iter()
        .find_map(|k| v.get(*k).and_then(Value::as_str))
        .map(str::to_owned)
}

/// A brand (client): becomes a CRM company.
#[derive(Clone, Debug, PartialEq)]
pub struct Brand {
    pub id: String,
    pub name: String,
    pub slug: String,
    pub archived: bool,
}

/// A project (board) under a brand.
#[derive(Clone, Debug, PartialEq)]
pub struct Project {
    pub id: String,
    pub brand_id: Option<String>,
    pub name: String,
}

/// A Library folder.
#[derive(Clone, Debug, PartialEq)]
pub struct Folder {
    pub id: String,
    pub name: String,
    pub path: String,
    /// `None` when quewd.com did not say: always list such a folder.
    pub file_count: Option<u64>,
}

/// A Library file, by reference only: no bytes.
#[derive(Clone, Debug, PartialEq)]
pub struct LibraryFile {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub mime: Option<String>,
    pub size: u64,
    pub folder_id: Option<String>,
    /// When quewd.com made the file, if it says (`createdAt`).
    pub created_at: Option<String>,
    /// When quewd.com last changed it, if it says (`updatedAt`).
    pub updated_at: Option<String>,
}

/// A task (QUEW workflow item).
#[derive(Clone, Debug, PartialEq)]
pub struct QuewdTask {
    pub id: String,
    pub number: Option<i64>,
    pub title: String,
    pub stage: Option<String>,
    pub project_id: Option<String>,
    pub brand_id: Option<String>,
    pub deadline: Option<String>,
    pub updated_at: Option<String>,
}

/// video / image / audio / document from a mime type.
fn kind_of(mime: Option<&str>) -> String {
    match mime.and_then(|m| m.split('/').next()) {
        Some("video") => "video",
        Some("image") => "image",
        Some("audio") => "audio",
        _ => "document",
    }
    .into()
}

impl Brand {
    pub fn parse(v: &Value) -> Option<Self> {
        Some(Self {
            id: s(v, &["id"])?,
            name: s(v, &["name"])?,
            slug: s(v, &["slug"]).unwrap_or_default(),
            archived: !v["archivedAt"].is_null() || !v["deletedAt"].is_null(),
        })
    }
}

impl Project {
    pub fn parse(v: &Value) -> Option<Self> {
        Some(Self {
            id: s(v, &["id"])?,
            brand_id: s(v, &["brandId"]),
            name: s(v, &["name"])?,
        })
    }
}

impl Folder {
    pub fn parse(v: &Value) -> Option<Self> {
        let name = s(v, &["name"])?;
        Some(Self {
            id: s(v, &["folderId", "id"])?,
            path: s(v, &["path"]).unwrap_or_else(|| name.clone()),
            name,
            file_count: v["fileCount"].as_u64(),
        })
    }
}

impl LibraryFile {
    pub fn parse(v: &Value) -> Option<Self> {
        Some(Self {
            id: s(v, &["id", "fileId"])?,
            name: s(v, &["name"])?,
            kind: kind_of(s(v, &["mime", "mimeType"]).as_deref()),
            mime: s(v, &["mime", "mimeType"]),
            size: v.get("size").and_then(Value::as_u64).unwrap_or(0),
            // The Library folder it sits in (`libraryParent`), else the legacy `folderId`; none = Library root.
            folder_id: v["libraryParent"]["id"]
                .as_str()
                .map(str::to_owned)
                .or_else(|| s(v, &["folderId"])),
            created_at: s(v, &["createdAt", "created_at"]),
            updated_at: s(v, &["updatedAt", "updated_at"]),
        })
    }
}

impl QuewdTask {
    pub fn parse(v: &Value) -> Option<Self> {
        Some(Self {
            id: s(v, &["id"])?,
            number: v["number"].as_i64(),
            title: s(v, &["title"])?,
            stage: v["stage"]["name"].as_str().map(str::to_owned),
            project_id: s(v, &["projectId"]),
            brand_id: v["project"]["brandId"].as_str().map(str::to_owned),
            deadline: s(v, &["deadline"]),
            updated_at: s(v, &["updatedAt"]),
        })
    }
}
