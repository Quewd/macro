use super::*;
use tokio_util::sync::CancellationToken;

#[test]
fn every_tool_is_served_and_every_program_has_one_argument_slot() {
    let tools = public_toolset();
    for name in CONNECTOR_TOOLS {
        assert!(tools.tools.contains_key(name), "{name} is not served");
    }
    let mut with_programs: Vec<&str> = PROGRAMS.iter().map(|(name, _)| *name).collect();
    with_programs.extend(["list_stages", "create_booking_link"]);
    with_programs.sort_unstable();
    let mut expected = CONNECTOR_TOOLS.to_vec();
    expected.sort_unstable();
    assert_eq!(with_programs, expected);
    for (name, program) in PROGRAMS {
        assert_eq!(program.matches(INPUT_SLOT).count(), 1, "{name}");
        assert!(
            program.contains("export async function main({ macro }: CodeContext)"),
            "{name}"
        );
    }
}

#[test]
fn arguments_reach_the_program_as_sent() {
    let update: UpdateTask = serde_json::from_value(serde_json::json!({
        "taskId": "t1",
        "deadline": null,
        "description": "New brief",
    }))
    .unwrap();
    let source = program_source("update_task", &update).unwrap();
    assert!(
        source.contains(r#"({"taskId":"t1","description":"New brief","deadline":null}) as Input"#),
        "{source}"
    );
    assert!(!source.contains(INPUT_SLOT));
    assert!(source.starts_with(PRELUDE));

    // Absent stays absent: a deadline left out is not cleared.
    let update: UpdateTask =
        serde_json::from_value(serde_json::json!({"taskId": "t1", "title": "Cut v2"})).unwrap();
    assert!(
        program_source("update_task", &update)
            .unwrap()
            .contains(r#"({"taskId":"t1","title":"Cut v2"}) as Input"#)
    );

    // The old defaults apply when an argument is left out.
    let messages: ListMessages =
        serde_json::from_value(serde_json::json!({"channelId": "c1"})).unwrap();
    assert_eq!(messages.limit, 30);
    let quew: ListQuewItems =
        serde_json::from_value(serde_json::json!({"filter": "TO_DO"})).unwrap();
    assert!(
        program_source("list_quew_items", &quew)
            .unwrap()
            .contains(r#"({"view":"queue","filter":"TO_DO","limit":20}) as Input"#)
    );
}

fn refused<T: serde::de::DeserializeOwned + Bounded>(arguments: serde_json::Value) -> String {
    let tool: T = serde_json::from_value(arguments).unwrap();
    tool.check().unwrap_err()
}

#[test]
fn the_old_connectors_bounds_are_enforced_before_anything_runs() {
    assert!(
        refused::<ListMessages>(serde_json::json!({"channelId": "c", "limit": 0}))
            .contains("limit")
    );
    assert!(
        refused::<ListMessages>(serde_json::json!({"channelId": "c", "limit": 101}))
            .contains("limit")
    );
    assert!(refused::<ListQuewItems>(serde_json::json!({"limit": 51})).contains("limit"));
    assert!(
        refused::<CreateTask>(serde_json::json!({"projectId": "p", "title": "   "}))
            .contains("title")
    );
    assert!(
        refused::<CreateTask>(serde_json::json!({"projectId": "p", "title": "x".repeat(301)}))
            .contains("300")
    );
    assert!(refused::<GetTask>(serde_json::json!({"taskId": "x".repeat(129)})).contains("taskId"));
    assert!(
        refused::<AddTaskComment>(serde_json::json!({"taskId": "t", "body": ""})).contains("body")
    );
    assert!(
        refused::<DraftEmail>(serde_json::json!({"to": [], "subject": "s", "body": "b"}))
            .contains("to")
    );
    assert!(
        refused::<DraftEmail>(
            serde_json::json!({"to": ["not an email"], "subject": "s", "body": "b"})
        )
        .contains("not an email")
    );
    assert!(
        refused::<CreateBookingLink>(
            serde_json::json!({"title": "Kickoff", "slug": "k", "durationMinutes": 4})
        )
        .contains("durationMinutes")
    );
    assert!(refused::<UpdateTask>(serde_json::json!({"taskId": "t"})).contains("at least one"));
    // A stage that is not one of list_stages' ids never reaches a program.
    assert!(
        serde_json::from_value::<UpdateTaskStatus>(
            serde_json::json!({"taskId": "t", "stageId": "shipped"})
        )
        .is_err()
    );

    let fits: DraftEmail = serde_json::from_value(serde_json::json!({
        "to": ["ann@example.com"], "subject": "s", "body": "x".repeat(EMAIL_BODY_MAX),
    }))
    .unwrap();
    assert!(fits.check().is_ok());
    assert!(program_source("draft_email", &fits).is_ok());
    // Within the old bounds, but escaping doubles it past code mode's limit.
    let escaped: DraftEmail = serde_json::from_value(serde_json::json!({
        "to": ["ann@example.com"], "subject": "s", "body": "\"".repeat(EMAIL_BODY_MAX),
    }))
    .unwrap();
    assert!(escaped.check().is_ok());
    assert!(program_source("draft_email", &escaped).is_err());
}

/// Arguments as an agent would send them, one set per program.
fn samples() -> Vec<(&'static str, serde_json::Value)> {
    vec![
        ("list_brands", serde_json::json!({"includeArchived": true})),
        (
            "list_projects",
            serde_json::json!({"brandId": "b1", "includeArchived": false}),
        ),
        (
            "list_tasks",
            serde_json::json!({"projectId": "p1", "stageId": "in_review", "search": "logo", "includeArchived": true}),
        ),
        ("get_task", serde_json::json!({"taskId": "t1"})),
        (
            "list_task_comments",
            serde_json::json!({"taskId": "t1", "filter": "open"}),
        ),
        (
            "list_task_revision_notes",
            serde_json::json!({"taskId": "t1"}),
        ),
        ("list_conversations", serde_json::json!({"query": "launch"})),
        (
            "list_messages",
            serde_json::json!({"channelId": "c1", "cursor": "x", "limit": 50}),
        ),
        ("list_bookings", serde_json::json!({"scope": "cancelled"})),
        (
            "list_recordings",
            serde_json::json!({"kind": "QONNECT", "search": "kickoff"}),
        ),
        (
            "get_recording_transcript",
            serde_json::json!({"recordingId": "0193a7e2-1b2c-7d3e-8f40-123456789abc"}),
        ),
        (
            "create_task",
            serde_json::json!({"projectId": "p1", "title": "Cut v2", "description": "Brief", "stageId": "in_progress", "deadline": "2026-12-20T17:00:00+01:00"}),
        ),
        (
            "add_task_comment",
            serde_json::json!({"taskId": "t1", "body": "Looks good", "visibility": "INTERNAL"}),
        ),
        (
            "send_chat_message",
            serde_json::json!({"channelId": "c1", "body": "Up now"}),
        ),
        (
            "update_task_status",
            serde_json::json!({"taskId": "t1", "stageId": "completed", "note": "Delivered", "visibility": "INTERNAL"}),
        ),
        (
            "draft_email",
            serde_json::json!({"to": ["ann@example.com"], "cc": ["cy@example.com"], "subject": "Hi", "body": "Draft"}),
        ),
        ("get_quew", serde_json::json!({})),
        (
            "list_quew_items",
            serde_json::json!({"view": "queue", "filter": "LATE", "search": "ad", "cursor": "20", "limit": 10}),
        ),
        (
            "update_task",
            serde_json::json!({"taskId": "t1", "title": "New", "description": null, "deadline": "2026-12-20T17:00:00Z", "stageId": "in_review"}),
        ),
    ]
}

/// Answers every run as if it succeeded, so the check is all that stands
/// between a program and success.
struct Accepts;

#[async_trait::async_trait]
impl code_execution::domain::CodeRunner for Accepts {
    async fn run(
        &self,
        _job: code_execution::domain::ExecutionJob,
        _events: &mut code_execution::domain::EventSink,
        _cancellation: CancellationToken,
    ) -> code_execution::domain::Outcome {
        code_execution::domain::Outcome::Succeeded {
            value: serde_json::Value::Null,
        }
    }
}

/// Every program type-checks against the SDK the runner bundles, as a call
/// would run it.
#[tokio::test]
#[ignore = "requires pinned Deno runtime"]
async fn every_program_type_checks_against_the_sdk() {
    use code_execution::domain::{
        EventKind, ExecuteRequest, ExecutionService, Limits, Outcome, RunEnvironment,
    };

    let root = tempfile::tempdir().unwrap();
    let binary = tokio::process::Command::new("which")
        .arg("deno")
        .output()
        .await
        .unwrap();
    assert!(binary.status.success(), "Deno must be on PATH");
    let checker = code_execution::outbound::deno::check::DenoChecker::new(
        String::from_utf8(binary.stdout).unwrap().trim().into(),
        root.path().to_owned(),
        2,
        8,
        64 * 1024,
    )
    .await
    .unwrap();
    let service = ExecutionService::new(
        std::sync::Arc::new(Accepts),
        std::sync::Arc::new(checker),
        Limits::default(),
    )
    .unwrap();
    let samples = samples();
    assert_eq!(samples.len(), PROGRAMS.len());
    for (name, arguments) in samples {
        let source = program_source(name, &arguments).unwrap();
        let mut handle = service
            .execute(
                ExecuteRequest {
                    source,
                    timeout_ms: 30_000,
                },
                RunEnvironment::default(),
            )
            .unwrap();
        let outcome = loop {
            match handle.events.recv().await.unwrap().kind {
                EventKind::Finished { outcome } => break outcome,
                _ => continue,
            }
        };
        assert!(
            matches!(outcome, Outcome::Succeeded { .. }),
            "{name}: {outcome:?}"
        );
        println!("type-checked {name}");
    }
    service.shutdown().await;
}

/// The programs behave as each tool promises against a fake SDK
/// (`fake_sdk_checks.ts`): INTERNAL comments stay inside the team, task
/// state is read from the task, truncation is reported, created tasks are
/// never duplicated by a retry, and per-item reads run concurrently.
#[test]
#[ignore = "requires pinned Deno runtime"]
fn programs_behave_against_a_fake_sdk() {
    let checks = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/src/inbound/toolset/quewd_connector/fake_sdk_checks.ts"
    );
    let output = std::process::Command::new("deno")
        .args([
            "test",
            "--no-check",
            "--allow-read",
            "--allow-write",
            checks,
        ])
        .output()
        .unwrap();
    let report = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    println!("{report}");
    assert!(output.status.success(), "{report}");
}
