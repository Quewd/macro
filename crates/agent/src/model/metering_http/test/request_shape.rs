use super::super::RequestShape;
use serde_json::json;

fn gemini(session: &str, prompt: &str) -> serde_json::Value {
    json!({
        "systemInstruction": {"parts": [{"text": "You are Q."}]},
        "tools": [{"functionDeclarations": [
            {"name": "ExecuteCode", "description": "Run a program.", "parameters": {"type": "object"}},
            {"name": "ReadCodeDocs", "description": "Read docs.", "parameters": {"type": "object"}}
        ]}],
        "contents": [{"role": "user", "parts": [{"text": session}, {"text": prompt}]}]
    })
}

#[test]
fn a_gemini_request_shows_its_system_prompt_tools_and_conversation() {
    let shape = RequestShape::of(&gemini("session a", "hi"));

    assert!(shape.system_bytes > 0, "{shape:?}");
    assert_eq!(shape.tool_count, 2, "{shape:?}");
    assert!(shape.largest_tools.starts_with("ExecuteCode="), "{shape:?}");
    assert_eq!(shape.message_count, 1, "{shape:?}");
    assert!(shape.conversation_bytes > 0, "{shape:?}");
}

#[test]
fn first_turns_of_two_sessions_share_a_prefix_fingerprint() {
    let first = RequestShape::of(&gemini("session a", "hi"));
    let second = RequestShape::of(&gemini("session b", "hello"));

    assert_eq!(first.prefix_fingerprint, second.prefix_fingerprint);
    assert_eq!(first.prefix_fingerprint.len(), 12);
}

#[test]
fn a_changed_system_prompt_changes_the_prefix_fingerprint() {
    let first = RequestShape::of(&gemini("session a", "hi"));
    let mut changed = gemini("session a", "hi");
    changed["systemInstruction"]["parts"][0]["text"] = json!("You are Q. It is 3 PM.");

    assert_ne!(
        first.prefix_fingerprint,
        RequestShape::of(&changed).prefix_fingerprint
    );
}
