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
