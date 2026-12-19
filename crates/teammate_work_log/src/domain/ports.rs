//! Ports of the work log.

use quewd_user_id::user_id::QuewdUserIdStr;
use uuid::Uuid;

use super::models::{
    EntityLink, NewWorkLog, WorkLogCursor, WorkLogEntry, WorkLogKind, WriteOutcome,
};

/// Storage of the work log.
pub trait WorkLogRepo: Send + Sync + 'static {
    /// The storage error.
    type Err: std::error::Error + Send + Sync + 'static;

    /// Store the row and its links unless its id exists. `None` when the id
    /// is another teammate's row.
    fn insert(
        &self,
        row: &NewWorkLog,
    ) -> impl Future<Output = Result<Option<WriteOutcome>, Self::Err>> + Send;

    /// The teammate's rows before `before`, newest first, at most `limit`,
    /// each with every link.
    fn page(
        &self,
        agent: &QuewdUserIdStr<'_>,
        before: Option<WorkLogCursor>,
        limit: u8,
    ) -> impl Future<Output = Result<Vec<WorkLogEntry>, Self::Err>> + Send;

    /// The teammate's revert requests before `before`, newest first, at most
    /// `limit` (one per self change at most).
    fn revert_requests(
        &self,
        agent: &QuewdUserIdStr<'_>,
        before: Option<WorkLogCursor>,
        limit: u8,
    ) -> impl Future<Output = Result<Vec<WorkLogEntry>, Self::Err>> + Send;

    /// The kind of the teammate's row `id`, when it has one.
    fn kind_of(
        &self,
        agent: &QuewdUserIdStr<'_>,
        id: Uuid,
    ) -> impl Future<Output = Result<Option<WorkLogKind>, Self::Err>> + Send;
}

/// Teams, as their owners (`crates/team_agents`, `crates/teams`) answer.
pub trait TeamMembership: Send + Sync + 'static {
    /// The team the teammate belongs to, when `reader` is on it too.
    fn shared_team(
        &self,
        agent: &QuewdUserIdStr<'_>,
        reader: &QuewdUserIdStr<'_>,
    ) -> impl Future<Output = Result<Option<Uuid>, rootcause::Report>> + Send;

    /// Whether the account is a teammate, not a person.
    fn is_teammate(
        &self,
        user: &QuewdUserIdStr<'_>,
    ) -> impl Future<Output = Result<bool, rootcause::Report>> + Send;
}

/// Whether someone can see an entity.
pub trait EntityVisibility: Send + Sync + 'static {
    /// Whether `user` can view the entity.
    fn can_view(
        &self,
        user: &QuewdUserIdStr<'_>,
        link: &EntityLink,
    ) -> impl Future<Output = Result<bool, rootcause::Report>> + Send;
}
