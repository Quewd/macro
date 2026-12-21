use super::{Decision, Outcome, can_download, decide};
use crate::inbound::Error;

#[test]
fn approval_is_final() {
    assert_eq!(
        decide(false, Decision::Approved, None).ok(),
        Some(Outcome::Record(None))
    );
    assert_eq!(
        decide(true, Decision::Approved, Some("again")).ok(),
        Some(Outcome::AlreadyApproved)
    );
    assert!(matches!(
        decide(true, Decision::Revisions, Some("change it")),
        Err(Error::Decided)
    ));
}

#[test]
fn revisions_need_a_note() {
    assert!(matches!(
        decide(false, Decision::Revisions, None),
        Err(Error::Invalid(_))
    ));
    assert!(matches!(
        decide(false, Decision::Revisions, Some("   ")),
        Err(Error::Invalid(_))
    ));
    assert_eq!(
        decide(false, Decision::Revisions, Some("  louder music ")).ok(),
        Some(Outcome::Record(Some("louder music".to_owned())))
    );
    let long = "x".repeat(2001);
    assert!(matches!(
        decide(false, Decision::Approved, Some(&long)),
        Err(Error::Invalid(_))
    ));
}

#[test]
fn download_waits_for_approval_unless_you_have_the_file() {
    assert!(!can_download(false, false));
    assert!(can_download(true, false));
    assert!(can_download(false, true));
}
