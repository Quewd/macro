use super::*;

#[test]
fn groups_are_read_from_a_fenced_answer_and_counted_from_one() {
    assert_eq!(
        proposed_groups("```json\n{\"groups\": [[1, 4], [2, 3]]}\n```"),
        vec![vec![0, 3], vec![1, 2]]
    );
}

#[test]
fn an_unreadable_answer_groups_nothing() {
    assert!(proposed_groups("Chats 1 and 4 look alike.").is_empty());
    assert!(proposed_groups("{\"groups\": \"1,4\"}").is_empty());
}

#[test]
fn only_a_certain_yes_with_a_summary_merges() {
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
