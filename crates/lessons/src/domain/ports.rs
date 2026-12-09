use super::models::Lesson;
use uuid::Uuid;

#[derive(Debug, thiserror::Error)]
pub enum LessonsError {
    #[error("lesson not found")]
    NotFound,
    #[error("{0}")]
    Invalid(String),
    #[error(transparent)]
    Db(#[from] anyhow::Error),
}

pub type Result<T> = std::result::Result<T, LessonsError>;

/// Where lessons live. Every call is scoped to one user.
#[async_trait::async_trait]
pub trait LessonsRepo: Send + Sync + 'static {
    async fn list(&self, user: &str, include_retired: bool) -> Result<Vec<Lesson>>;

    async fn get(&self, user: &str, id: Uuid) -> Result<Option<Lesson>>;

    async fn find_by_fingerprint(&self, user: &str, fingerprint: &str) -> Result<Option<Lesson>>;

    /// Insert, or replace the row with the same id.
    async fn save(&self, user: &str, lesson: &Lesson) -> Result<()>;

    /// Returns whether a row was removed.
    async fn delete(&self, user: &str, id: Uuid) -> Result<bool>;

    async fn mark_loaded(&self, user: &str, ids: &[Uuid]) -> Result<()>;
}
