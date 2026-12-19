#![deny(missing_docs)]
//! A user's conversation sidebar sections: named groups of chat threads and
//! where each thread sits, stored as one small document per user so the
//! arrangement follows them across devices.
//!
//! The server owns the document's size, shape and a version for safe
//! overwrites; what a section means (sorting, suggestions) is the client's.

pub mod domain;

#[cfg(feature = "inbound")]
pub mod inbound;

#[cfg(feature = "postgres")]
pub mod outbound;
