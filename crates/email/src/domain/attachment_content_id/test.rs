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
    assert_eq!(current.split_once('@'), Some(("notes", "attachments.quewd.com")));
    assert_eq!(legacy.split_once('@'), Some(("notes", "attachments.macro.com")));
}
