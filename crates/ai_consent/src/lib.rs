//! Whether an account agreed to share what it submits with outside AI providers.
//!
//! # Architecture
//!
//! - **domain**: the model, the error type, the repository port, and the service
//! - **outbound**: the PostgreSQL repository (`postgres` feature)
//! - **inbound**: the Axum router (`inbound` feature)

#![deny(missing_docs)]

pub mod domain;

#[cfg(feature = "inbound")]
pub mod inbound;

#[cfg(feature = "outbound")]
pub mod outbound;
