use super::*;

#[test]
fn likely_chats_are_read_from_a_fenced_answer_and_counted_from_one() {
    assert_eq!(
        likely_chats("```json\n{\"continues\": [4, 1]}\n```"),
        vec![3, 0]
    );
}

#[test]
fn an_unreadable_answer_picks_nothing() {
    assert!(likely_chats("Chat 4 looks alike.").is_empty());
    assert!(likely_chats("{\"continues\": \"4\"}").is_empty());
}

#[test]
fn only_a_certain_yes_with_a_summary_matches() {
    let verdict = |same: bool, certain: bool, summary: &str| {
        confirmed_summary(&format!(
            "{{\"same_work\": {same}, \"certain\": {certain}, \"summary\": \"{summary}\"}}"
        ))
    };
    assert_eq!(
        verdict(true, true, " Fixed the header. ").as_deref(),
        Some("Fixed the header.")
    );
    assert_eq!(verdict(true, false, "Fixed the header."), None);
    assert_eq!(verdict(false, true, "Fixed the header."), None);
    assert_eq!(verdict(true, true, " "), None);
    assert_eq!(confirmed_summary("yes"), None);
}
