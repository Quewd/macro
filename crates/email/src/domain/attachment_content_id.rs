//! The Content-ID Quewd gives a file it attaches to outgoing mail when the
//! file has none of its own (`<file-id>@attachments.quewd.com`).
//!
//! The host is only a namespace inside the message's MIME headers: nothing
//! resolves it. Mail written before the host changed carries
//! [`LEGACY_ATTACHMENT_CONTENT_ID_HOST`], and drafts and synced copies of that
//! mail keep it, so matching accepts both hosts (see the
//! `email_attachment_cid_matches` database function).

#[cfg(test)]
mod test;

/// The host of every Content-ID Quewd generates.
pub const ATTACHMENT_CONTENT_ID_HOST: &str = "attachments.quewd.com";

/// The host Content-IDs were generated with before; still matched, never written.
pub const LEGACY_ATTACHMENT_CONTENT_ID_HOST: &str = "attachments.macro.com";

/// The Content-ID for a file Quewd attaches, keyed by its id.
pub fn attachment_content_id(id: impl std::fmt::Display) -> String {
    format!("{id}@{ATTACHMENT_CONTENT_ID_HOST}")
}

/// Every Content-ID a file keyed by `id` may carry: the current one first, then
/// the legacy one. A removal recorded for a generated id covers both.
pub fn attachment_content_ids(id: impl std::fmt::Display) -> [String; 2] {
    [
        attachment_content_id(&id),
        format!("{id}@{LEGACY_ATTACHMENT_CONTENT_ID_HOST}"),
    ]
}
