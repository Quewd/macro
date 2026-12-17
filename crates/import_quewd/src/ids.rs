//! Deterministic link row ids.

use uuid::Uuid;

/// The foreign_entity source name for every row this crate writes.
pub const SOURCE: &str = "quewd";

/// `foreign_entity_id` for an item: `<kind>:<quewd id>`.
pub fn foreign_id(kind: &str, quewd_id: &str) -> String {
    format!("{kind}:{quewd_id}")
}

/// The one owner key: the `stored_for_id` the rows are filed under. Row ids and
/// row scope both come from it, so two users can never share a primary key.
pub fn link_id(stored_for_id: &str, kind: &str, quewd_id: &str) -> Uuid {
    let ns = Uuid::new_v5(&Uuid::NAMESPACE_OID, stored_for_id.as_bytes());
    Uuid::new_v5(&ns, format!("{SOURCE}:{kind}:{quewd_id}").as_bytes())
}

/// Folders made in the app carry this prefix on their Quewd id
/// (`folder:app-<uuid>`). quewd.com never lists them, so a sync must not drop them.
pub const APP_FOLDER_PREFIX: &str = "app-";

/// Whether a row was made in the app rather than read from quewd.com.
pub fn is_app_made(foreign_entity_id: &str) -> bool {
    foreign_entity_id
        .strip_prefix("folder:")
        .is_some_and(|id| id.starts_with(APP_FOLDER_PREFIX))
}

/// The key under a row's metadata that holds the person's own edits
/// (`name`, `folderId`, `path`), kept over what quewd.com says.
pub const LOCAL: &str = "local";

/// A row's metadata as the person sees it: their edits over quewd.com's values,
/// without the `local` key itself.
pub fn effective(metadata: &serde_json::Value) -> serde_json::Value {
    let mut out = metadata.clone();
    let Some(object) = out.as_object_mut() else {
        return out;
    };
    if let Some(serde_json::Value::Object(local)) = object.remove(LOCAL) {
        for (key, value) in local {
            if !value.is_null() {
                object.insert(key, value);
            }
        }
    }
    out
}
