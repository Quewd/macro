use super::is_listed;

#[test]
fn only_listed_emails_get_full_access() {
    let raw = Some(r#"["Listed@Example.com", " b@x.io "]"#);
    assert!(is_listed(raw, "listed@example.com"));
    assert!(is_listed(raw, "b@x.io"));
    assert!(!is_listed(raw, "other@example.com"));
}

#[test]
fn a_missing_empty_or_broken_list_names_nobody() {
    for raw in [
        None,
        Some(""),
        Some("[]"),
        Some("not json"),
        Some(r#"{"a":1}"#),
        Some("[1,2]"),
    ] {
        assert!(!is_listed(raw, "listed@example.com"), "{raw:?}");
    }
    assert!(!is_listed(Some(r#"[""]"#), ""));
}
