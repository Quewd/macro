use super::models::{LessonSource, LessonStatus, NewLesson, Outcome};
use super::rank::{self, PROMOTE_AFTER, RETIRE_AFTER};
use super::service::{LessonsService, describe_call, scope_for_tool};
use crate::outbound::memory_repo::MemoryLessonsRepo;
use serde_json::json;

const USER: &str = "macro|eric@example.com";
const OTHER: &str = "macro|someone@example.com";

fn service() -> LessonsService<MemoryLessonsRepo> {
    LessonsService::new(MemoryLessonsRepo::default())
}

fn failure(error: &str) -> NewLesson {
    NewLesson {
        scope: "tasks".into(),
        tried: "create a task".into(),
        went_wrong: error.into(),
        do_instead: None,
        source: LessonSource::ToolFailure,
        agent: "quew".into(),
    }
}

#[test]
fn same_mistake_with_different_ids_is_one_fingerprint() {
    let a = rank::fingerprint(
        "tasks",
        "Task 8f3a21c0-1111-2222-3333-444455556666 has no company 4821",
    );
    let b = rank::fingerprint(
        "tasks",
        "Task 0a0a0a0a-9999-8888-7777-666655554444 has no company 77",
    );
    let other_scope = rank::fingerprint("crm", "Task x has no company");

    assert_eq!(a, b);
    assert_ne!(a, other_scope);
}

#[test]
fn camel_case_and_plurals_meet_plain_words() {
    let tool = rank::tokens("tool:CreateDocument");
    let ask = rank::tokens("please create documents for the client");

    assert!(tool.intersection(&ask).count() >= 2);
}

#[tokio::test]
async fn a_failed_tool_call_writes_a_lesson_the_next_turn_loads() {
    let service = service();

    // The mistake: assigning a task by display name instead of user id.
    let recorded = service
        .record_tool_failure(
            USER,
            "quew",
            "ExecuteCode",
            &json!({"source": "await macro.tasks.create({ name: 'Call', assignees: ['Eric'] })"}),
            "assignees must be user ids, got 'Eric'",
        )
        .await
        .unwrap()
        .expect("a failure with an error teaches something");
    assert_eq!(recorded.scope, "tasks");
    assert_eq!(recorded.source, LessonSource::ToolFailure);

    // The agent recovers and says how.
    service
        .record(
            USER,
            NewLesson {
                tried: "assign the task to Eric by name".into(),
                went_wrong: "The assignee has to be a user id, not a name".into(),
                do_instead: Some("Look the person up with macro.users.search and pass the id".into()),
                ..failure("")
            },
        )
        .await
        .unwrap();

    // The next turn, a request about tasks, reads the fix.
    let loaded = service
        .for_turn(USER, "Create a task for Eric to call the client")
        .await
        .unwrap();

    assert_eq!(loaded.len(), 1, "the agent's fix fills the recorded failure, no second row");
    assert!(loaded[0].do_instead.contains("users.search"));
    assert!(loaded[0].went_wrong.contains("user ids"));
    let block = rank::render_block(&loaded);
    assert!(block.contains("users.search"));
    assert!(block.contains(&loaded[0].id.to_string()));

    // An unrelated request does not carry it, and nobody else sees it.
    assert!(
        service
            .for_turn(USER, "Summarize my calendar for Friday")
            .await
            .unwrap()
            .is_empty()
    );
    assert!(service.for_turn(OTHER, "create a task").await.unwrap().is_empty());
}

#[tokio::test]
async fn repeating_a_mistake_merges_instead_of_adding_a_row() {
    let service = service();
    for id in ["12", "13", "14"] {
        service
            .record_tool_failure(
                USER,
                "claude-code",
                "CreateDocument",
                &json!({}),
                &format!("folder {id} is read only"),
            )
            .await
            .unwrap();
    }

    let all = service.list(USER, true).await.unwrap();

    assert_eq!(all.len(), 1);
    assert_eq!(all[0].occurrences, 3);
}

#[tokio::test]
async fn lessons_that_keep_helping_are_promoted_and_load_for_any_task() {
    let service = service();
    let lesson = service
        .record(
            USER,
            NewLesson {
                do_instead: Some("Attach the client with SetEntityProperty on the company property".into()),
                ..failure("task has no company")
            },
        )
        .await
        .unwrap();

    for _ in 0..PROMOTE_AFTER {
        service.rate(USER, lesson.id, Outcome::Helped).await.unwrap();
    }
    let promoted = service.list(USER, false).await.unwrap().remove(0);
    assert!(promoted.promoted);

    let loaded = service.for_turn(USER, "plan my weekend").await.unwrap();
    assert_eq!(loaded.len(), 1);
}

#[tokio::test]
async fn contradicted_lessons_are_retired_and_stop_loading() {
    let service = service();
    let lesson = service
        .record(
            USER,
            NewLesson {
                do_instead: Some("Use the folder name".into()),
                ..failure("could not move file")
            },
        )
        .await
        .unwrap();

    for _ in 0..RETIRE_AFTER {
        service
            .rate(USER, lesson.id, Outcome::Contradicted)
            .await
            .unwrap();
    }

    let all = service.list(USER, true).await.unwrap();
    assert_eq!(all[0].status, LessonStatus::Retired);
    assert!(service.list(USER, false).await.unwrap().is_empty());
    assert!(
        service
            .for_turn(USER, "move a file into a folder")
            .await
            .unwrap()
            .is_empty()
    );
}

#[tokio::test]
async fn one_win_does_not_cancel_two_losses() {
    let service = service();
    let lesson = service
        .record(
            USER,
            NewLesson {
                do_instead: Some("Do the thing".into()),
                ..failure("thing broke")
            },
        )
        .await
        .unwrap();

    service.rate(USER, lesson.id, Outcome::Helped).await.unwrap();
    service.rate(USER, lesson.id, Outcome::Contradicted).await.unwrap();
    let after = service.rate(USER, lesson.id, Outcome::Contradicted).await.unwrap();

    assert_eq!(after.status, LessonStatus::Retired);
}

#[tokio::test]
async fn a_new_fix_replaces_the_old_one_and_restarts_its_proof() {
    let service = service();
    let first = service
        .record(
            USER,
            NewLesson {
                do_instead: Some("Old fix".into()),
                ..failure("it broke")
            },
        )
        .await
        .unwrap();
    service.rate(USER, first.id, Outcome::Helped).await.unwrap();

    let replaced = service
        .record(
            USER,
            NewLesson {
                do_instead: Some("Better fix".into()),
                ..failure("it broke")
            },
        )
        .await
        .unwrap();

    assert_eq!(replaced.id, first.id);
    assert_eq!(replaced.do_instead, "Better fix");
    assert_eq!(replaced.confirmations, 0);
}

#[tokio::test]
async fn a_rejection_is_recorded_and_the_user_can_delete_it() {
    let service = service();
    let lesson = service
        .record_rejection(USER, "quew", "SendEmail", &json!({"to": "a@b.c", "body": "hi"}))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(lesson.source, LessonSource::UserRejection);

    service.delete(USER, lesson.id).await.unwrap();

    assert!(service.list(USER, true).await.unwrap().is_empty());
    assert!(service.delete(USER, lesson.id).await.is_err());
}

#[tokio::test]
async fn lessons_about_lessons_are_never_written() {
    let service = service();

    let recorded = service
        .record_tool_failure(USER, "quew", "RecordLesson", &json!({}), "invalid arguments")
        .await
        .unwrap();

    assert!(recorded.is_none());
    assert!(service.list(USER, true).await.unwrap().is_empty());
}

#[test]
fn calls_are_described_without_whole_message_bodies() {
    let long = "x".repeat(500);
    let text = describe_call("SendChannelMessage", &json!({"channel": "c1", "text": long}));

    assert!(text.len() < 200);
    assert!(text.starts_with("SendChannelMessage("));
    assert_eq!(scope_for_tool("Foo", &json!({})), "tool:Foo");
}
