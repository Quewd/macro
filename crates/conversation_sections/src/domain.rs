//! The stored document, its limits, and the port to storage.

use std::future::Future;

use quewd_user_id::user_id::QuewdUserIdStr;
use serde_json::Value;

/// Version of the document format this server understands.
pub const DOCUMENT_FORMAT: i64 = 1;
/// Most sections one user may keep.
pub const MAX_SECTIONS: usize = 50;
/// Longest section name, in characters.
pub const MAX_SECTION_NAME_CHARS: usize = 80;
/// Largest serialized document, in bytes.
pub const MAX_DOCUMENT_BYTES: usize = 400 * 1024;

/// A user's stored document and the version it was stored at.
#[derive(Debug, Clone, PartialEq)]
pub struct StoredSections {
    /// The document as the client wrote it.
    pub document: Value,
    /// Starts at 1 and rises with each successful write.
    pub version: i64,
}

/// Why a write was refused.
#[derive(Debug, thiserror::Error)]
pub enum SectionsError {
    /// The document is not one the server will store.
    #[error("{0}")]
    Invalid(String),
    /// Someone else wrote since the caller read; the caller should re-read.
    #[error("the sections changed elsewhere; reload and try again")]
    Conflict,
    /// Storage failed.
    #[error("storage error")]
    Storage(#[source] Box<dyn std::error::Error + Send + Sync>),
}

/// Check a document before it is stored.
pub fn validate_document(document: &Value) -> Result<(), SectionsError> {
    let invalid = |message: &str| Err(SectionsError::Invalid(message.to_string()));
    let Some(root) = document.as_object() else {
        return invalid("the document must be an object");
    };
    if root.get("version").and_then(Value::as_i64) != Some(DOCUMENT_FORMAT) {
        return invalid("unsupported document version");
    }
    let Some(sections) = root.get("sections").and_then(Value::as_array) else {
        return invalid("sections must be a list");
    };
    if sections.len() > MAX_SECTIONS {
        return invalid("too many sections");
    }
    for section in sections {
        let id_ok = section
            .get("id")
            .and_then(Value::as_str)
            .is_some_and(|id| !id.is_empty() && id.len() <= 64);
        let name_ok = section
            .get("name")
            .and_then(Value::as_str)
            .is_some_and(|name| {
                !name.trim().is_empty() && name.chars().count() <= MAX_SECTION_NAME_CHARS
            });
        if !id_ok || !name_ok {
            return invalid("each section needs an id and a name of reasonable length");
        }
    }
    for key in ["placements", "classified"] {
        if root.get(key).is_some_and(|value| !value.is_object()) {
            return invalid("placements and classified must be objects");
        }
    }
    let size = serde_json::to_vec(document)
        .map(|bytes| bytes.len())
        .unwrap_or(usize::MAX);
    if size > MAX_DOCUMENT_BYTES {
        return invalid("the document is too large");
    }
    Ok(())
}

/// Storage for one document per user.
pub trait SectionsRepo: Send + Sync + 'static {
    /// The user's document, if they have saved one.
    fn get(
        &self,
        user: &QuewdUserIdStr<'_>,
    ) -> impl Future<Output = Result<Option<StoredSections>, SectionsError>> + Send;

    /// Store `document` when the stored version is still `base_version`
    /// (`0` meaning nothing is stored yet); returns the new version.
    fn put(
        &self,
        user: &QuewdUserIdStr<'_>,
        document: &Value,
        base_version: i64,
    ) -> impl Future<Output = Result<i64, SectionsError>> + Send;
}

#[cfg(test)]
mod test;
