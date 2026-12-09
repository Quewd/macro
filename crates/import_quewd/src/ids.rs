//! Deterministic link row ids.

use uuid::Uuid;

/// The foreign_entity source name for every row this crate writes.
pub const SOURCE: &str = "quewd";

/// `foreign_entity_id` for an item: `<kind>:<quewd id>`.
pub fn foreign_id(kind: &str, quewd_id: &str) -> String {
    format!("{kind}:{quewd_id}")
}

/// Same owner + same Quewd item always gives the same row id.
pub fn link_id(owner: &Uuid, kind: &str, quewd_id: &str) -> Uuid {
    Uuid::new_v5(owner, format!("{SOURCE}:{kind}:{quewd_id}").as_bytes())
}
