#![deny(missing_docs)]
//! Quips: short public posts for the whole community, and the one profile
//! every account has (it is created the first time anything asks for it).
//!
//! - **domain**: models, the repository port and the rules.
//! - **inbound**: the Axum router.
//! - **outbound**: the Postgres repository.

pub mod domain;

#[cfg(feature = "inbound")]
pub mod inbound;

#[cfg(any(feature = "postgres", feature = "report-mail", feature = "source-fetch"))]
pub mod outbound;
