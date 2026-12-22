//! Driven adapters.

#[cfg(feature = "postgres")]
pub mod pg_quips_repo;

#[cfg(feature = "report-mail")]
pub mod report_mail;

#[cfg(feature = "postgres")]
pub mod pg_source_store;

#[cfg(feature = "source-fetch")]
pub mod feed_xml;

#[cfg(feature = "source-fetch")]
pub mod http_source_client;
