use super::*;

fn user(email: &str) -> MacroUserIdStr<'static> {
    MacroUserIdStr::try_from(format!("macro|{email}")).unwrap()
}

#[test]
fn nobody_may_connect_until_the_setting_names_someone() {
    for unset in [None, Some(""), Some("  \t"), Some("[]")] {
        let access = GmailAccess::parse(unset).unwrap();
        assert!(!access.allows(&user("person@example.com")), "{unset:?}");
    }
}

#[test]
fn only_the_named_accounts_may_connect() {
    let access = GmailAccess::parse(Some(r#"[" Invited@Example.com "]"#)).unwrap();
    assert!(access.allows(&user("invited@example.com")));
    assert!(access.allows(&user("INVITED@example.com")));
    assert!(!access.allows(&user("person@example.com")));
    assert!(!access.allows(&user("invited@example.com.evil.test")));
}

#[test]
fn opening_to_everyone_has_to_be_said() {
    let access = GmailAccess::parse(Some(" everyone ")).unwrap();
    assert!(access.allows(&user("person@example.com")));
}

#[test]
fn a_setting_it_cannot_read_is_refused_without_quoting_it() {
    for (setting, error) in [
        ("person@example.com", GmailAccessConfigError::Malformed),
        ("true", GmailAccessConfigError::Malformed),
        (r#"["a@example.com", 3]"#, GmailAccessConfigError::Malformed),
        (
            r#"["a@example.com", "person"]"#,
            GmailAccessConfigError::InvalidEmail { index: 1 },
        ),
    ] {
        let refused = GmailAccess::parse(Some(setting)).unwrap_err();
        assert_eq!(refused, error);
        assert!(!refused.to_string().contains("person"));
    }
    let listed = GmailAccess::parse(Some(r#"["person@example.com"]"#)).unwrap();
    assert!(!format!("{listed:?}").contains("person"));
}
