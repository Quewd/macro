//! Lessons composition root: the tools run over the shared Postgres store.
use ::lessons::{domain::LessonsService, outbound::pg_lessons_repo::PgLessonsRepo};

pub type ToolLessonsContext = ::lessons::inbound::toolset::LessonsToolContext<PgLessonsRepo>;

/// The lessons service the hosts use to record failures and load a turn's
/// lessons.
pub type PgLessonsService = LessonsService<PgLessonsRepo>;

pub fn build_lessons_service(pool: sqlx::PgPool) -> PgLessonsService {
    LessonsService::new(PgLessonsRepo::new(pool))
}

pub fn build_lessons_tool_context(pool: sqlx::PgPool) -> ToolLessonsContext {
    ToolLessonsContext {
        service: build_lessons_service(pool),
    }
}
