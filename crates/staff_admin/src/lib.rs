//! Staff admin: the read-only overview behind the Admin settings tab.
//!
//! Lists people (roles, team, quota, when they were last signed in), AI usage
//! and cost per person, and PayPal subscriptions. Every read requires the
//! `write:admin_panel` permission; everyone else is refused.
//!
//! # Architecture
//!
//! - **domain**: models, ports, and the service implementation
//! - **outbound**: PostgreSQL reads
//! - **inbound**: Axum handlers

#![deny(missing_docs)]

pub mod domain;

#[cfg(feature = "inbound")]
pub mod inbound;

#[cfg(feature = "postgres")]
pub mod outbound;
