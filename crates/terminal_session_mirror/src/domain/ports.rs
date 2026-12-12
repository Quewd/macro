//! Ports of the mirrored session list.

use quewd_user_id::user_id::MacroUserIdStr;

use crate::domain::models::{ComputerName, ComputerSession, MirroredSession, MirrorError};

/// The bounds a replace keeps a person's lists within.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limits {
    /// Most computers a person may mirror from.
    pub max_computers: u32,
    /// Computers silent this many days are dropped (and not counted).
    pub stale_after_days: u32,
}

/// What a replace did.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Replaced {
    /// The computer's list now is exactly the one given.
    Done,
    /// Nothing changed: this new computer would pass the cap.
    TooManyComputers,
}

/// Storage of each user's mirrored sessions.
pub trait MirrorRepo: Send + Sync + 'static {
    /// The error storage reports.
    type Err: std::error::Error + Send + Sync + 'static;

    /// Replace everything mirrored from this computer for this user, first
    /// dropping their stale computers. Replaces for one user run one at a time.
    fn replace(
        &self,
        user_id: &MacroUserIdStr<'_>,
        computer: &ComputerName,
        sessions: &[MirroredSession],
        limits: Limits,
    ) -> impl Future<Output = Result<Replaced, Self::Err>> + Send;

    /// Every session mirrored for this user from computers that are not
    /// stale, most recent first.
    fn list(
        &self,
        user_id: &MacroUserIdStr<'_>,
        limit: usize,
    ) -> impl Future<Output = Result<Vec<ComputerSession>, Self::Err>> + Send;
}

/// The mirrored session list as drivers use it.
pub trait SessionMirror: Send + Sync + 'static {
    /// Replace the caller's list for one computer.
    fn replace(
        &self,
        user_id: &MacroUserIdStr<'_>,
        computer: ComputerName,
        sessions: Vec<MirroredSession>,
    ) -> impl Future<Output = Result<(), MirrorError>> + Send;

    /// The caller's sessions on every computer, most recent first.
    fn list(
        &self,
        user_id: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<Vec<ComputerSession>, MirrorError>> + Send;
}
