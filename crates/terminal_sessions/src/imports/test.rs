use std::time::SystemTime;

use super::*;

const CHATGPT: &str = r#"[{
  "id": "6a1f0c2e-1111-4222-8333-444455556666",
  "title": "Plan the launch",
  "create_time": 1765400000.5,
  "update_time": 1765400600.0,
  "current_node": "c",
  "mapping": {
    "root": {"id": "root", "message": null, "parent": null, "children": ["a"]},
    "a": {"id": "a", "parent": "root", "children": ["b"], "message": {"author": {"role": "user"}, "create_time": 1765400001, "content": {"content_type": "text", "parts": ["When do we ship?"]}}},
    "b": {"id": "b", "parent": "a", "children": ["c", "x"], "message": {"author": {"role": "assistant"}, "create_time": 1765400002, "content": {"content_type": "text", "parts": ["Friday."]}}},
    "x": {"id": "x", "parent": "b", "children": [], "message": {"author": {"role": "user"}, "content": {"content_type": "text", "parts": ["an abandoned edit"]}}},
    "c": {"id": "c", "parent": "b", "children": [], "message": {"author": {"role": "user"}, "create_time": 1765400003, "content": {"content_type": "text", "parts": ["Thanks"]}}}
  }
}]"#;

const CLAUDE: &str = r#"[{
  "uuid": "0b6e4a90-2222-4333-8444-555566667777",
  "name": "Caption ideas",
  "created_at": "2026-12-01T10:00:00.000000Z",
  "updated_at": "2026-12-01T10:05:00.000000Z",
  "chat_messages": [
    {"sender": "human", "text": "Give me three", "created_at": "2026-12-01T10:00:01Z"},
    {"sender": "assistant", "text": "", "content": [{"type": "text", "text": "One, two, three."}], "created_at": "2026-12-01T10:00:02Z"}
  ]
}]"#;

const GROK: &str = r#"{"conversations": [{
  "conversation": {"id": "9c2d1e00-3333-4444-8555-666677778888", "title": "Bots", "create_time": "2026-11-30T09:00:00Z", "modify_time": "2026-11-30T09:10:00Z"},
  "responses": [
    {"response": {"message": "Hi Grok", "sender": "human", "create_time": {"$date": {"$numberLong": "1764493200000"}}}},
    {"response": {"message": "Hello.", "sender": "ASSISTANT", "create_time": {"$date": {"$numberLong": "1764493201000"}}}}
  ]
}]}"#;

fn texts(home: &Path, source: Source, id: &str) -> Vec<(bool, String)> {
    let session = crate::find(home, source, id, SystemTime::now()).expect("listed");
    crate::read_page(&session, 0)
        .unwrap()
        .items
        .into_iter()
        .filter_map(|item| match item {
            Item::User { text, .. } => Some((true, text)),
            Item::Assistant { text, .. } => Some((false, text)),
            _ => None,
        })
        .collect()
}

#[test]
fn a_chatgpt_export_follows_the_kept_branch_only() {
    let home = tempfile::tempdir().unwrap();
    let report = import_json(home.path(), CHATGPT.as_bytes()).unwrap();
    assert_eq!(
        report,
        Imported {
            source: Source::ChatGpt,
            conversations: 1
        }
    );
    assert_eq!(
        texts(
            home.path(),
            Source::ChatGpt,
            "6a1f0c2e-1111-4222-8333-444455556666"
        ),
        [
            (true, "When do we ship?".into()),
            (false, "Friday.".into()),
            (true, "Thanks".into())
        ]
    );
    let listed = crate::discover(home.path(), SystemTime::now());
    let row = listed.iter().find(|s| s.source == Source::ChatGpt).unwrap();
    assert_eq!(row.title, "Plan the launch");
    assert_eq!(row.last_activity_ms, 1_765_400_600_000);
}

#[test]
fn a_claude_export_reads_text_or_its_content_parts() {
    let home = tempfile::tempdir().unwrap();
    import_json(home.path(), CLAUDE.as_bytes()).unwrap();
    assert_eq!(
        texts(
            home.path(),
            Source::ClaudeAi,
            "0b6e4a90-2222-4333-8444-555566667777"
        ),
        [
            (true, "Give me three".into()),
            (false, "One, two, three.".into())
        ]
    );
}

#[test]
fn a_grok_export_is_read_too() {
    let home = tempfile::tempdir().unwrap();
    import_json(home.path(), GROK.as_bytes()).unwrap();
    assert_eq!(
        texts(
            home.path(),
            Source::GrokChat,
            "9c2d1e00-3333-4444-8555-666677778888"
        ),
        [(true, "Hi Grok".into()), (false, "Hello.".into())]
    );
}

#[test]
fn importing_again_replaces_and_unknown_files_are_refused() {
    let home = tempfile::tempdir().unwrap();
    import_json(home.path(), CLAUDE.as_bytes()).unwrap();
    import_json(home.path(), CLAUDE.as_bytes()).unwrap();
    let count = crate::discover(home.path(), SystemTime::now())
        .iter()
        .filter(|s| s.source == Source::ClaudeAi)
        .count();
    assert_eq!(count, 1);
    assert!(import_json(home.path(), b"{\"something\": 1}").is_err());
    let evil = CLAUDE.replace("0b6e4a90-2222-4333-8444-555566667777", "../../escape");
    import_json(home.path(), evil.as_bytes()).unwrap();
    assert!(!home.path().join(".quewd-desktop/escape.json").exists());
}
