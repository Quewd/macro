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

fn target() -> ProviderCalendarTarget {
    let at = |v: &str| chrono::DateTime::parse_from_rfc3339(v).expect("instant").to_utc();
    ProviderCalendarTarget {
        binding: None,
        provider: crate::domain::models::CalendarProvider::Icloud,
        owner_id: "macro|someone@example.com".into(),
        email_link_id: uuid::Uuid::nil(),
        account_id: uuid::Uuid::nil(),
        calendar_id: uuid::Uuid::nil(),
        provider_calendar_id: "https://caldav.example.com/1/home/".into(),
        observed_access_role: Some("reader".into()),
        is_read_only: true,
        range: crate::domain::models::OccurrenceRange {
            starts_at: at("2026-03-01T00:00:00Z"),
            ends_at: at("2026-05-01T00:00:00Z"),
            start_date: at("2026-03-01T00:00:00Z").date_naive(),
            end_date: at("2026-05-01T00:00:00Z").date_naive(),
        },
    }
}

const EVENT: &str = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:a@example.com\r\nDTSTART:20260310T090000Z\r\nDTEND:20260310T100000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

#[test]
fn only_the_servers_own_404_makes_an_event_gone() {
    let urls = vec![
        "https://caldav.example.com/1/home/a@example.com/1.ics".to_owned(),
        "https://caldav.example.com/1/home/gone.ics".to_owned(),
    ];
    let fetched = vec![
        Fetched::Found(icloud_calendar::EventResource {
            url: "https://caldav.example.com/1/home/a%40example.com/1.ics".into(),
            etag: None,
            ics: EVENT.into(),
        }),
        Fetched::Gone {
            url: "https://caldav.example.com/1/home/gone.ics".into(),
        },
    ];
    let read = reads(&target(), None, &urls, fetched.clone()).expect("both answered");
    assert_eq!(read[0].0, urls[0], "the listing's URL stays the id");
    assert!(matches!(read[0].1, IcloudEventRead::Read(_)), "found under its other encoding");
    assert!(matches!(read[1].1, IcloudEventRead::Gone));

    let silent = reads(&target(), None, &urls, fetched[..1].to_vec());
    assert_eq!(
        silent.map(|_| ()).map_err(|e| e.kind()),
        Err(CalendarProviderErrorKind::Transient),
        "an event the server left out is read again, never deleted"
    );
}

#[test]
fn pages_of_a_truncated_listing_add_up_and_the_last_word_wins() {
    use std::collections::BTreeSet;
    let page = |changed: &[&str], removed: &[&str]| icloud_calendar::SyncPage {
        changed: changed
            .iter()
            .map(|u| icloud_calendar::Member { url: (*u).into(), etag: None })
            .collect(),
        removed: removed.iter().map(|u| (*u).to_string()).collect(),
        token: "t".into(),
        truncated: true,
    };
    let (mut changed, mut removed) = (BTreeSet::new(), BTreeSet::new());
    merge_page(&mut changed, &mut removed, &page(&["a", "b"], &["c"]));
    merge_page(&mut changed, &mut removed, &page(&["c"], &["a"]));
    assert_eq!(changed, BTreeSet::from(["b".to_owned(), "c".to_owned()]));
    assert_eq!(removed, BTreeSet::from(["a".to_owned()]));
}
