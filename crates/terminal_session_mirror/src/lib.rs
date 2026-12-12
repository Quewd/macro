#![deny(missing_docs)]
//! The list of agent sessions on a user's own computers (Claude Code, Codex,
//! Grok), mirrored to the cloud so every device shows it.
//!
//! The desktop app reads the list from the session bridge on the computer and
//! replaces that computer's copy here; any device signed in as the same user
//! reads it back. Only the listing is stored, never a transcript, and every
//! read and write is scoped to the signed-in user.
//!
//! - **domain**: models, the repository port and the service.
//! - **inbound**: the Axum router.
//! - **outbound**: the Postgres repository.

pub mod domain;
pub mod inbound;
pub mod outbound;
