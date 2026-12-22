//! Studio's History: what each person generated with a Studio tool.
//!
//! # Architecture
//!
//! - **domain**: models, errors, ports, and the service
//! - **outbound**: the PostgreSQL repository (`postgres` feature)
//! - **inbound**: the Axum router (`inbound` feature)

#![deny(missing_docs)]

pub mod domain;

#[cfg(feature = "inbound")]
pub mod inbound;

#[cfg(feature = "postgres")]
pub mod outbound;
