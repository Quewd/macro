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
    for (name, program) in PROGRAMS {
        let source = program.replacen(INPUT_SLOT, "({}) as Input", 1);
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
