use std::time::{Duration, SystemTime, UNIX_EPOCH};

use super::*;

const ID: &str = "76370934-d6e9-4df1-b579-be673f68449f";

fn meta(dir: &Path, id: &str, body: &str) {
    let session = dir.join(SESSIONS_DIR).join(id);
    std::fs::create_dir_all(&session).unwrap();
    std::fs::write(session.join("meta.json"), body).unwrap();
}

fn at(ms: u64) -> SystemTime {
    UNIX_EPOCH + Duration::from_millis(ms)
}

#[test]
fn lists_every_grok_session_with_title_folder_and_date() {
    let home = tempfile::tempdir().unwrap();
    meta(
        home.path(),
        ID,
        r#"{"sessionId":"76370934-d6e9-4df1-b579-be673f68449f","createdAtMs":1000,"updatedAtMs":5000,
            "title":"Overnight Quewd MVP swarm","isArchived":true,
            "workspacePaths":["/Users/me/code/quewd","/Users/me/code/next"]}"#,
    );
    let sessions = sessions(home.path(), at(5000 + 10 * 60_000));
    assert_eq!(sessions.len(), 1);
    let s = &sessions[0];
    assert_eq!(s.source, Source::Grok);
    assert_eq!(s.id, ID);
    assert_eq!(s.title, "Overnight Quewd MVP swarm");
    assert_eq!(s.cwd, "/Users/me/code/quewd");
    assert_eq!(s.project, "quewd");
    assert_eq!(s.started_in, "grok-app");
    assert_eq!(s.last_activity_ms, 5000);
    assert!(!s.working);
    assert!(!s.alive);
}

#[test]
fn a_session_updated_just_now_is_working_and_a_nameless_one_gets_a_title() {
    let home = tempfile::tempdir().unwrap();
    meta(
        home.path(),
        ID,
        r#"{"sessionId":"76370934-d6e9-4df1-b579-be673f68449f","updatedAtMs":5000,"title":"","workspacePaths":[]}"#,
    );
    let s = &sessions(home.path(), at(5000 + 1000))[0];
    assert!(s.working);
    assert_eq!(s.title, "Grok session");
    assert_eq!(s.cwd, "");
}

#[test]
fn skips_broken_meta_and_ids_that_are_not_session_ids() {
    let home = tempfile::tempdir().unwrap();
    meta(home.path(), ID, "not json");
    meta(
        home.path(),
        "other",
        r#"{"sessionId":"../../etc","updatedAtMs":1}"#,
    );
    assert!(sessions(home.path(), at(10)).is_empty());
}

#[test]
fn turns_stored_messages_into_what_was_said_in_order() {
    let rows = r#"[
      {"rowid":1,"value":"{\"role\":\"system\",\"content\":\"You are an AI coding assistant\"}"},
      {"rowid":2,"value":"{\"role\":\"user\",\"content\":\"<user_info>\\nOS Version: darwin\\n</user_info>\"}"},
      {"rowid":3,"value":"{\"role\":\"user\",\"content\":[{\"type\":\"text\",\"text\":\"<timestamp>Monday</timestamp>\\n<user_query>\\npick up the session\\n</user_query>\"}]}"},
      {"rowid":4,"value":"{\"role\":\"assistant\",\"content\":[{\"type\":\"reasoning\",\"text\":\"\"},{\"type\":\"text\",\"text\":\"On it.\"}]}"},
      {"rowid":7,"value":"not a message"}
    ]"#;
    let (items, last) = items_from_rows(rows);
    assert_eq!(
        items,
        vec![
            Item::User {
                text: "pick up the session".to_owned(),
                at: None
            },
            Item::Assistant {
                text: "On it.".to_owned(),
                at: None
            },
        ]
    );
    assert_eq!(last, Some(7));
}
