use super::ReviewerLogin;
use sha2::{Digest, Sha256};

const EMAIL: &str = "reviewer@example.com";
const CODE: &str = "Test-Fixed-Code-0001";

fn hash(code: &str) -> String {
    Sha256::digest(code.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn on() -> ReviewerLogin {
    ReviewerLogin::from_values(Some(EMAIL), Some(&hash(CODE)), None)
}

#[test]
fn the_reviewer_email_with_the_fixed_code_is_accepted() {
    assert!(on().accepts(EMAIL, CODE));
    assert!(on().accepts("  Reviewer@Example.com ", CODE));
}

#[test]
fn a_different_email_with_the_fixed_code_fails() {
    assert!(!on().accepts("someone-else@example.com", CODE));
    assert!(!on().is_reviewer("someone-else@example.com"));
}

#[test]
fn a_wrong_code_fails() {
    for wrong in ["", "wrong", "Test-Fixed-Code-0002", &CODE.to_lowercase()] {
        assert!(!on().accepts(EMAIL, wrong), "{wrong:?}");
    }
}

#[test]
fn unset_or_unusable_config_disables_it() {
    let h = hash(CODE);
    for login in [
        ReviewerLogin::from_values(None, None, None),
        ReviewerLogin::from_values(Some(EMAIL), None, None),
        ReviewerLogin::from_values(None, Some(&h), None),
        ReviewerLogin::from_values(Some(""), Some(&h), None),
        ReviewerLogin::from_values(Some("not-an-email"), Some(&h), None),
        ReviewerLogin::from_values(Some(EMAIL), Some("short"), None),
        ReviewerLogin::from_values(Some(EMAIL), Some(&"z".repeat(64)), None),
        ReviewerLogin::off(),
    ] {
        assert!(!login.is_enabled());
        assert!(!login.accepts(EMAIL, CODE));
        assert!(!login.is_reviewer(EMAIL));
    }
}

#[test]
fn the_hard_switch_turns_it_off() {
    let h = hash(CODE);
    let off = ReviewerLogin::from_values(Some(EMAIL), Some(&h), Some("true"));
    assert!(!off.is_enabled());
    assert!(!off.accepts(EMAIL, CODE));
    // Anything but "true" leaves it on.
    assert!(ReviewerLogin::from_values(Some(EMAIL), Some(&h), Some("false")).is_enabled());
}
