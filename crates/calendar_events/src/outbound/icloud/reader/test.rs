use super::*;

#[test]
fn apple_colours_lose_their_alpha_and_junk_is_dropped() {
    assert_eq!(color(Some("#FF2968FF")).as_deref(), Some("#FF2968"));
    assert_eq!(color(Some("#1badf8")).as_deref(), Some("#1badf8"));
    assert_eq!(color(Some("red")), None);
    assert_eq!(color(Some("#12345")), None);
    assert_eq!(color(None), None);
}

#[test]
fn only_a_refused_password_asks_for_reconnection() {
    let kind = |error| provider_error(error).kind();
    assert_eq!(kind(CaldavError::Rejected), CalendarProviderErrorKind::ReauthRequired);
    assert_eq!(kind(CaldavError::TokenExpired), CalendarProviderErrorKind::SyncTokenExpired);
    assert_eq!(kind(CaldavError::Unavailable("503".into())), CalendarProviderErrorKind::Transient);
    assert_eq!(kind(CaldavError::Refused(403)), CalendarProviderErrorKind::Permanent);
    assert_eq!(kind(CaldavError::NotFound), CalendarProviderErrorKind::Permanent);
}

#[test]
fn a_zone_quewd_does_not_know_is_no_zone() {
    assert_eq!(known_zone(Some("Europe/Berlin")), Some(chrono_tz::Europe::Berlin));
    assert_eq!(known_zone(Some("W. Europe Standard Time")), None);
}
