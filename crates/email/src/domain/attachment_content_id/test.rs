use super::*;

#[test]
fn generated_content_ids_use_the_quewd_host() {
    let id = uuid::Uuid::nil();
    assert_eq!(
        attachment_content_id(id),
        "00000000-0000-0000-0000-000000000000@attachments.quewd.com"
    );
    assert!(!attachment_content_id(id).contains("macro"));
}

#[test]
fn both_hosts_are_known_for_matching_older_mail() {
    let [current, legacy] = attachment_content_ids("notes");
    assert_eq!(
        current.split_once('@'),
        Some(("notes", "attachments.quewd.com"))
    );
    assert_eq!(
        legacy.split_once('@'),
        Some(("notes", "attachments.macro.com"))
    );
}

#[test]
fn a_generated_id_matches_itself_under_either_host_and_nothing_else() {
    let [current, legacy] = attachment_content_ids("file-1");
    assert!(same_attachment_content_id(&current, &format!("<{legacy}>")));
    assert!(same_attachment_content_id("<stable-cid>", "stable-cid"));
    assert!(!same_attachment_content_id(
        &current,
        &attachment_content_id("file-2")
    ));
    let (local, _) = current.split_once('@').unwrap();
    assert!(!same_attachment_content_id(
        &current,
        &format!("{local}@example.org")
    ));
}
