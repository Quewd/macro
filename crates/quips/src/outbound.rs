//! Driven adapters.

#[cfg(feature = "postgres")]
pub mod pg_quips_repo;

#[cfg(feature = "report-mail")]
pub mod report_mail;
