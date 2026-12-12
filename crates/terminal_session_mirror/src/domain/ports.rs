//! Ports of the mirrored session list.

use quewd_user_id::user_id::MacroUserIdStr;

use crate::domain::models::{ComputerName, ComputerSession, MirroredSession, MirrorError};

/// Storage of each user's mirrored sessions.
pub trait MirrorRepo: Send + Sync + 'static {
    /// The error storage reports.
    type Err: std::error::Error + Send + Sync + 'static;

    /// Replace everything mirrored from this computer for this user.
    fn replace(
        &self,
        user_id: &MacroUserIdStr<'_>,
        computer: &ComputerName,
        sessions: &[MirroredSession],
    ) -> impl Future<Output = Result<(), Self::Err>> + Send;

    /// Every session mirrored for this user, most recent first.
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
