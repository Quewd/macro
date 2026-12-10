use super::configured;

#[test]
fn no_server_unless_the_build_names_one() {
    assert_eq!(configured(None), None);
    assert_eq!(configured(Some("")), None);
    assert_eq!(configured(Some("   ")), None);
}

#[test]
fn uses_the_named_server() {
    assert_eq!(
        configured(Some(" https://updates.example.test/ ")),
        Some("https://updates.example.test/")
    );
}
