use std::path::Path;
use std::time::{Duration, SystemTime};

use super::*;

const CLAUDE_ID: &str = "11111111-2222-4333-8444-555555555555";
const CODEX_ID: &str = "01a25baf-8e4e-72d0-8684-614cba217115";

fn claude_transcript() -> String {
    [
        r#"{"type":"permission-mode","permissionMode":"default","sessionId":"x"}"#,
        r#"{"type":"user","cwd":"/Users/me/QUEWD/app","entrypoint":"cli","sessionId":"x","timestamp":"2026-12-09T10:00:00Z","message":{"role":"user","content":"Fix the login bug"}}"#,
        r#"{"type":"assistant","cwd":"/Users/me/QUEWD/app","timestamp":"2026-12-09T10:00:05Z","message":{"content":[{"type":"thinking","thinking":"hmm"},{"type":"text","text":"Looking at the login code."}]}}"#,
        r#"{"type":"assistant","cwd":"/Users/me/QUEWD/app","timestamp":"2026-12-09T10:00:06Z","message":{"content":[{"type":"tool_use","id":"t1","name":"Read","input":{"file_path":"/Users/me/QUEWD/app/login.ts"}}]}}"#,
        r#"{"type":"user","cwd":"/Users/me/QUEWD/app","timestamp":"2026-12-09T10:00:07Z","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"export function login() {}"}]}}"#,
        r#"{"type":"assistant","isSidechain":true,"message":{"content":[{"type":"text","text":"subagent chatter"}]}}"#,
        r#"{"type":"user","isMeta":true,"message":{"content":"<command-name>/clear</command-name>"}}"#,
        r#"{"type":"assistant","cwd":"/Users/me/QUEWD/app","message":{"content":[{"type":"tool_use","id":"t2","name":"Edit","input":{"file_path":"/Users/me/QUEWD/app/login.ts","old_string":"a","new_string":"b"}}]}}"#,
        r#"{"type":"ai-title","aiTitle":"Fix login bug","sessionId":"x"}"#,
    ]
    .join("\n")
        + "\n"
}

fn codex_transcript() -> String {
    [
        r#"{"timestamp":"2026-12-09T11:00:00Z","type":"session_meta","payload":{"id":"01a25baf-8e4e-72d0-8684-614cba217115","cwd":"/Users/me/QUEWD/site","originator":"codex_cli_rs"}}"#,
        r#"{"timestamp":"2026-12-09T11:00:01Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"<environment_context>...</environment_context>"}]}}"#,
        r##"{"timestamp":"2026-12-09T11:00:01Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"# AGENTS.md instructions for /Users/me\n..."}]}}"##,
        r#"{"timestamp":"2026-12-09T11:00:02Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Make the header blue\nplease"}]}}"#,
        r#"{"timestamp":"2026-12-09T11:00:03Z","type":"response_item","payload":{"type":"function_call","name":"shell","arguments":"{\"command\":[\"cat\",\"header.css\"]}","call_id":"c1"}}"#,
        r#"{"timestamp":"2026-12-09T11:00:04Z","type":"response_item","payload":{"type":"function_call_output","call_id":"c1","output":"h1 { color: red }"}}"#,
        r#"{"timestamp":"2026-12-09T11:00:05Z","type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Done, the header is blue."}]}}"#,
    ]
    .join("\n")
        + "\n"
}

fn home() -> tempfile::TempDir {
    let home = tempfile::tempdir().unwrap();
    let project = home.path().join(".claude/projects/-Users-me-QUEWD-app");
    std::fs::create_dir_all(project.join(CLAUDE_ID).join("subagents")).unwrap();
    std::fs::write(
        project.join(format!("{CLAUDE_ID}.jsonl")),
        claude_transcript(),
    )
    .unwrap();
    // Subagent transcripts are not sessions of their own.
    std::fs::write(
        project.join(CLAUDE_ID).join("subagents/agent-1.jsonl"),
        claude_transcript(),
    )
    .unwrap();
    let day = home.path().join(".codex/sessions/2026/12/09");
    std::fs::create_dir_all(&day).unwrap();
    std::fs::write(
        day.join(format!("rollout-2026-12-09T11-42-41-{CODEX_ID}.jsonl")),
        codex_transcript(),
    )
    .unwrap();
    home
}

fn snapshot(dir: &Path) -> Vec<(std::path::PathBuf, Vec<u8>, SystemTime)> {
    let mut out = Vec::new();
    let mut dirs = vec![dir.to_owned()];
    while let Some(dir) = dirs.pop() {
        for entry in std::fs::read_dir(dir).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                dirs.push(path);
            } else {
                let modified = entry.metadata().unwrap().modified().unwrap();
                out.push((path.clone(), std::fs::read(&path).unwrap(), modified));
            }
        }
    }
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

#[test]
fn lists_claude_and_codex_sessions_with_title_project_and_state() {
    let home = home();
    let sessions = discover(home.path(), SystemTime::now());
    assert_eq!(sessions.len(), 2, "{sessions:?}");

    let claude = sessions
        .iter()
        .find(|s| s.source == Source::ClaudeCode)
        .unwrap();
    assert_eq!(claude.id, CLAUDE_ID);
    assert_eq!(claude.title, "Fix login bug");
    assert_eq!(claude.project, "app");
    assert_eq!(claude.cwd, "/Users/me/QUEWD/app");
    assert_eq!(claude.started_in, "terminal");
    assert!(claude.working, "just written, so working");

    let codex = sessions.iter().find(|s| s.source == Source::Codex).unwrap();
    assert_eq!(codex.id, CODEX_ID);
    assert_eq!(codex.title, "Make the header blue");
    assert_eq!(codex.project, "site");
    assert_eq!(codex.started_in, "terminal");
}

#[test]
fn codex_uses_its_own_thread_name_and_hides_spawned_threads() {
    let home = home();
    std::fs::write(
        home.path().join(".codex/session_index.jsonl"),
        format!("{{\"id\":\"{CODEX_ID}\",\"thread_name\":\"Old\"}}\n{{\"id\":\"{CODEX_ID}\",\"thread_name\":\"Blue header\"}}\n"),
    )
    .unwrap();
    let spawned = home.path().join(".codex/sessions/2026/12/09/rollout-2026-12-09T12-00-00-01a25baf-0000-7000-8000-000000000001.jsonl");
    std::fs::write(
        &spawned,
        r#"{"type":"session_meta","payload":{"cwd":"/x","originator":"Codex Desktop","source":{"subagent":{"parent":"p"}}}}"#.to_owned() + "\n",
    )
    .unwrap();
    let sessions = discover(home.path(), SystemTime::now());
    let codex: Vec<_> = sessions
        .iter()
        .filter(|s| s.source == Source::Codex)
        .collect();
    assert_eq!(codex.len(), 1, "{codex:?}");
    assert_eq!(codex[0].title, "Blue header");
}

#[test]
fn a_quiet_transcript_is_not_working() {
    let home = home();
    let later = SystemTime::now() + WORKING_WINDOW + Duration::from_secs(5);
    assert!(discover(home.path(), later).iter().all(|s| !s.working));
}

#[test]
fn claude_mirror_has_messages_tool_calls_and_files_read() {
    let items = claude_items(&claude_transcript());
    assert_eq!(
        items[0],
        Item::User {
            text: "Fix the login bug".into(),
            at: Some("2026-12-09T10:00:00Z".into())
        }
    );
    assert!(
        matches!(&items[1], Item::Assistant { text, .. } if text == "Looking at the login code.")
    );
    assert!(matches!(&items[2], Item::ToolCall { name, summary, .. }
        if name == "Read" && summary == "Read: /Users/me/QUEWD/app/login.ts"));
    assert!(
        matches!(&items[3], Item::ToolResult { id, text, .. } if id == "t1" && text.contains("login()"))
    );
    assert!(
        !items
            .iter()
            .any(|i| matches!(i, Item::Assistant { text, .. } if text.contains("subagent"))),
        "sidechain hidden"
    );
    assert!(
        !items
            .iter()
            .any(|i| matches!(i, Item::User { text, .. } if text.contains("/clear"))),
        "meta hidden"
    );
    assert_eq!(
        files_touched(&items),
        vec!["/Users/me/QUEWD/app/login.ts".to_owned()]
    );
}

#[test]
fn codex_mirror_has_messages_and_commands() {
    let items = codex_items(&codex_transcript());
    assert_eq!(items.len(), 4, "{items:?}");
    assert!(
        matches!(&items[0], Item::User { text, .. } if text.starts_with("Make the header blue"))
    );
    assert!(
        matches!(&items[1], Item::ToolCall { summary, .. } if summary == "shell: cat header.css")
    );
    assert!(matches!(&items[2], Item::ToolResult { text, .. } if text.contains("red")));
    assert!(matches!(&items[3], Item::Assistant { text, .. } if text.contains("blue")));
}

#[test]
fn reading_pages_tails_only_new_whole_lines() {
    let home = home();
    let session = find(
        home.path(),
        Source::ClaudeCode,
        CLAUDE_ID,
        SystemTime::now(),
    )
    .unwrap();
    let first = read_page(&session, 0).unwrap();
    assert_eq!(first.next_offset, claude_transcript().len() as u64);

    // A half-written line is left for the next read.
    let mut file = std::fs::OpenOptions::new()
        .append(true)
        .open(&session.path)
        .unwrap();
    std::io::Write::write_all(
        &mut file,
        br#"{"type":"assistant","message":{"content":[{"type":"text","text":"Fixed it."}]}}"#,
    )
    .unwrap();
    let partial = read_page(&session, first.next_offset).unwrap();
    assert!(partial.items.is_empty());
    assert_eq!(partial.next_offset, first.next_offset);

    std::io::Write::write_all(&mut file, b"\n").unwrap();
    let next = read_page(&session, first.next_offset).unwrap();
    assert!(matches!(&next.items[..], [Item::Assistant { text, .. }] if text == "Fixed it."));
}

#[test]
fn a_long_transcript_first_reads_its_end_from_a_line_start() {
    let home = home();
    let session = find(
        home.path(),
        Source::ClaudeCode,
        CLAUDE_ID,
        SystemTime::now(),
    )
    .unwrap();
    let filler = format!(
        "{}\n",
        r#"{"type":"assistant","message":{"content":[{"type":"text","text":"old"}]}}"#
    );
    let mut file = std::fs::OpenOptions::new()
        .append(true)
        .open(&session.path)
        .unwrap();
    for _ in 0..(FIRST_READ_BYTES as usize / filler.len() + 10) {
        std::io::Write::write_all(&mut file, filler.as_bytes()).unwrap();
    }
    std::io::Write::write_all(
        &mut file,
        b"{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"newest\"}]}}\n",
    )
    .unwrap();
    let page = read_page(&session, 0).unwrap();
    assert!(page.items.len() as u64 <= FIRST_READ_BYTES / filler.len() as u64 + 1);
    assert!(matches!(page.items.last(), Some(Item::Assistant { text, .. }) if text == "newest"));
    assert!(
        !page.items.iter().any(|i| matches!(i, Item::User { .. })),
        "the start was left out"
    );
}

#[test]
fn ids_never_become_paths() {
    let home = home();
    for id in ["../../etc/passwd", "..", "a/b", "", CODEX_ID] {
        assert!(
            find(home.path(), Source::ClaudeCode, id, SystemTime::now()).is_none(),
            "{id}"
        );
    }
    assert!(find(home.path(), Source::Codex, CODEX_ID, SystemTime::now()).is_some());
}

#[test]
fn secrets_in_transcripts_are_masked() {
    let token = "ghp_0123456789abcdefghijklmnopqrstuvwxyzAB";
    let line = format!(
        r#"{{"type":"user","message":{{"content":[{{"type":"tool_result","tool_use_id":"t","content":"GITHUB_TOKEN={token}"}}]}}}}"#
    );
    let items = claude_items(&format!("{line}\n"));
    let Item::ToolResult { text, .. } = &items[0] else {
        panic!("{items:?}")
    };
    assert!(!text.contains(token), "{text}");
}

/// The one thing that must not break: listing and mirroring never change a
/// byte or a timestamp of the agents' own files.
#[test]
fn reading_never_changes_session_files() {
    let home = home();
    let before = snapshot(home.path());
    std::thread::sleep(Duration::from_millis(20));
    let now = SystemTime::now();
    for session in discover(home.path(), now) {
        let found = find(home.path(), session.source, &session.id, now).unwrap();
        read_page(&found, 0).unwrap();
        read_page(&found, 7).unwrap();
    }
    assert_eq!(snapshot(home.path()), before);
}

#[test]
fn a_replaced_transcript_says_it_starts_again() {
    let home = tempfile::tempdir().unwrap();
    let project = home.path().join(".claude/projects/-tmp-app");
    std::fs::create_dir_all(&project).unwrap();
    let file = project.join("11111111-2222-4333-8444-555555555555.jsonl");
    std::fs::write(
        &file,
        r#"{"type":"user","cwd":"/tmp/app","entrypoint":"cli","message":{"role":"user","content":"hi"}}"#.to_owned() + "\n",
    )
    .unwrap();
    let session = discover(home.path(), SystemTime::now()).remove(0);
    let first = read_page(&session, 0).unwrap();
    assert!(!first.reset);
    let again = read_page(&session, first.next_offset + 500).unwrap();
    assert!(again.reset, "an offset past the end restarts from the top");
    assert_eq!(again.items.len(), first.items.len());
}

#[test]
fn archived_codex_threads_are_listed_and_readable() {
    let home = home();
    let archived = home.path().join(".codex/archived_sessions");
    std::fs::create_dir_all(&archived).unwrap();
    let id = "01a25baf-8e4e-72d0-8684-614cba217116";
    std::fs::write(
        archived.join(format!("rollout-2026-11-01T09-00-00-{id}.jsonl")),
        codex_transcript(),
    )
    .unwrap();
    let sessions = discover(home.path(), SystemTime::now());
    assert!(
        sessions.iter().any(|s| s.source == Source::Codex && s.id == id),
        "{sessions:?}"
    );
    assert!(find(home.path(), Source::Codex, id, SystemTime::now()).is_some());
}

#[test]
fn grok_sessions_are_listed_beside_claude_and_codex() {
    let home = home();
    let dir = home
        .path()
        .join(grok::SESSIONS_DIR)
        .join("76370934-d6e9-4df1-b579-be673f68449f");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("meta.json"),
        r#"{"sessionId":"76370934-d6e9-4df1-b579-be673f68449f","updatedAtMs":1,"title":"Swarm","workspacePaths":["/w/q"]}"#,
    )
    .unwrap();
    let sessions = discover(home.path(), SystemTime::now());
    assert!(sessions.iter().any(|s| s.source == Source::Grok && s.title == "Swarm"));
    assert!(find(home.path(), Source::Grok, "76370934-d6e9-4df1-b579-be673f68449f", SystemTime::now()).is_some());
    assert!(find(home.path(), Source::Grok, "../x", SystemTime::now()).is_none());
}
