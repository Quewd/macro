use super::PgLessonsRepo;
use crate::domain::{LessonsService, NewLesson, Outcome, LessonSource};

const USER: &str = "macro|lessons-test@example.com";

fn new_lesson(error: &str) -> NewLesson {
    NewLesson {
        scope: "tasks".into(),
        tried: "create a task".into(),
        went_wrong: error.into(),
        do_instead: Some("use the id".into()),
        source: LessonSource::ToolFailure,
        agent: "quew".into(),
    }
}

/// Runs the real SQL against a migrated database: `DATABASE_URL=... cargo test -p lessons --lib pg_lessons_repo -- --ignored`.
#[tokio::test]
#[ignore = "needs a migrated local database"]
async fn rows_round_trip_merge_rate_and_delete() {
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL");
    let pool = sqlx::PgPool::connect(&url).await.unwrap();
    sqlx::query("DELETE FROM agent_lesson WHERE user_id = $1")
        .bind(USER)
        .execute(&pool)
        .await
        .unwrap();
    let service = LessonsService::new(PgLessonsRepo::new(pool));

    let first = service.record(USER, new_lesson("db error 41")).await.unwrap();
    let merged = service.record(USER, new_lesson("db error 99")).await.unwrap();
    assert_eq!(first.id, merged.id);
    assert_eq!(merged.occurrences, 2);

    let rated = service.rate(USER, first.id, Outcome::Helped).await.unwrap();
    assert_eq!(rated.confirmations, 1);

    let loaded = service.for_turn(USER, "create a task").await.unwrap();
    assert_eq!(loaded.len(), 1);
    assert_eq!(service.list(USER, true).await.unwrap()[0].times_loaded, 1);

    service.delete(USER, first.id).await.unwrap();
    assert!(service.list(USER, true).await.unwrap().is_empty());
}
