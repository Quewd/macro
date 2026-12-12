use chrono::{DateTime, NaiveDate, Utc};
use uuid::Uuid;

use super::*;
use crate::domain::models::{CalendarProvider, OccurrenceRange};

fn target() -> ProviderCalendarTarget {
    ProviderCalendarTarget {
        binding: None,
        provider: CalendarProvider::Icloud,
        owner_id: "macro|someone@example.com".into(),
        email_link_id: Uuid::nil(),
        account_id: Uuid::nil(),
        calendar_id: Uuid::nil(),
        provider_calendar_id: "https://p01-caldav.icloud.com/1/calendars/home/".into(),
        observed_access_role: Some("owner".into()),
        is_read_only: false,
        range: OccurrenceRange {
            starts_at: at("2026-03-01T00:00:00Z"),
            ends_at: at("2026-05-01T00:00:00Z"),
            start_date: date("2026-03-01"),
            end_date: date("2026-05-01"),
        },
    }
}

fn at(value: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(value).expect("instant").with_timezone(&Utc)
}

fn date(value: &str) -> NaiveDate {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").expect("date")
}

fn ics(body: &str) -> String {
    format!("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Apple Inc.//iCloud//EN\r\n{body}END:VCALENDAR\r\n")
        .replace("\n", "\r\n")
        .replace("\r\r\n", "\r\n")
}

const RESOURCE: &str = "https://p01-caldav.icloud.com/1/calendars/home/a.ics";

fn starts(projection: &IcloudProjection) -> Vec<(String, DateTime<Utc>, DateTime<Utc>)> {
    projection
        .upsert
        .occurrences
        .iter()
        .map(|o| match &o.time {
            EventTime::Timed {
                starts_at, ends_at, ..
            } => (o.occurrence_key.clone(), *starts_at, *ends_at),
            EventTime::AllDay { .. } => panic!("timed expected"),
        })
        .collect()
}

#[test]
fn a_zoned_event_lands_at_its_real_instant() {
    let text = ics("BEGIN:VEVENT
UID:dentist@example.com
DTSTAMP:20260301T080000Z
DTSTART;TZID=Europe/Berlin:20260310T093000
DTEND;TZID=Europe/Berlin:20260310T101500
SUMMARY:Dentist\\, then lunch
DESCRIPTION:Bring the card\\nand the form
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, Some("\"e1\""), &text).expect("event");
    let event = &projection.upsert.event;
    assert_eq!(
        event.time,
        EventTime::Timed {
            starts_at: at("2026-03-10T08:30:00Z"),
            ends_at: at("2026-03-10T09:15:00Z"),
            time_zone: Some("Europe/Berlin".into()),
        }
    );
    assert_eq!(event.title, "Dentist, then lunch");
    assert_eq!(event.description.as_deref(), Some("Bring the card\nand the form"));
    assert_eq!(event.ical_uid, "dentist@example.com");
    assert_eq!(projection.upsert.occurrences.len(), 1);
    assert_eq!(projection.upsert.source.kind(), "icloud");
    let source = projection.upsert.source.details();
    assert_eq!(source.provider_event_id, RESOURCE);
    assert_eq!(source.provider_etag.as_deref(), Some("\"e1\""));
}

#[test]
fn a_weekly_series_keeps_its_local_time_across_daylight_saving() {
    // New York moves its clocks on 2026-03-08: 09:00 local is 14:00 UTC
    // before and 13:00 UTC after.
    let text = ics("BEGIN:VEVENT
UID:standup@example.com
DTSTART;TZID=America/New_York:20260302T090000
DTEND;TZID=America/New_York:20260302T091500
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Standup
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("series");
    assert_eq!(
        starts(&projection)
            .into_iter()
            .map(|(_, start, end)| (start, end))
            .collect::<Vec<_>>(),
        vec![
            (at("2026-03-02T14:00:00Z"), at("2026-03-02T14:15:00Z")),
            (at("2026-03-09T13:00:00Z"), at("2026-03-09T13:15:00Z")),
            (at("2026-03-16T13:00:00Z"), at("2026-03-16T13:15:00Z")),
        ]
    );
    assert_eq!(
        projection.upsert.event.recurrence_lines,
        vec!["RRULE:FREQ=WEEKLY;COUNT=3".to_owned()]
    );
}

#[test]
fn excluded_moved_and_cancelled_occurrences_show_as_apple_left_them() {
    let text = ics("BEGIN:VEVENT
UID:gym@example.com
DTSTART;TZID=Europe/London:20260304T180000
DTEND;TZID=Europe/London:20260304T190000
RRULE:FREQ=WEEKLY;COUNT=4
EXDATE;TZID=Europe/London:20260311T180000
SUMMARY:Gym
END:VEVENT
BEGIN:VEVENT
UID:gym@example.com
RECURRENCE-ID;TZID=Europe/London:20260318T180000
DTSTART;TZID=Europe/London:20260319T070000
DTEND;TZID=Europe/London:20260319T080000
SUMMARY:Gym (morning)
END:VEVENT
BEGIN:VEVENT
UID:gym@example.com
RECURRENCE-ID;TZID=Europe/London:20260325T180000
DTSTART;TZID=Europe/London:20260325T180000
DTEND;TZID=Europe/London:20260325T190000
STATUS:CANCELLED
SUMMARY:Gym
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("series");
    assert_eq!(
        starts(&projection),
        vec![
            (
                "2026-03-04T18:00:00+00:00".into(),
                at("2026-03-04T18:00:00Z"),
                at("2026-03-04T19:00:00Z")
            ),
            (
                "2026-03-18T18:00:00+00:00".into(),
                at("2026-03-19T07:00:00Z"),
                at("2026-03-19T08:00:00Z")
            ),
        ]
    );
    let moved = &projection.upsert.overrides;
    assert_eq!(moved.len(), 1);
    assert_eq!(moved[0].title.as_deref(), Some("Gym (morning)"));
    assert_eq!(moved[0].original_time, EventStart::Timed(at("2026-03-18T18:00:00Z")));
}

#[test]
fn an_all_day_event_without_an_end_lasts_one_day() {
    let text = ics("BEGIN:VEVENT
UID:birthday@example.com
DTSTART;VALUE=DATE:20260402
SUMMARY:Birthday
TRANSP:TRANSPARENT
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("event");
    assert_eq!(
        projection.upsert.event.time,
        EventTime::AllDay {
            start_date: date("2026-04-02"),
            end_date: date("2026-04-03"),
        }
    );
    assert_eq!(projection.upsert.event.transparency, EventTransparency::Transparent);
    assert_eq!(projection.upsert.occurrences.len(), 1);
}

#[test]
fn a_duration_ends_the_event() {
    let text = ics("BEGIN:VEVENT
UID:call@example.com
DTSTART:20260305T150000Z
DURATION:PT1H30M
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("event");
    assert_eq!(
        projection.upsert.event.time,
        EventTime::Timed {
            starts_at: at("2026-03-05T15:00:00Z"),
            ends_at: at("2026-03-05T16:30:00Z"),
            time_zone: None,
        }
    );
}

#[test]
fn a_time_quewd_cannot_place_is_unreadable_not_guessed() {
    let floating = ics("BEGIN:VEVENT
UID:float@example.com
DTSTART:20260305T150000
DTEND:20260305T160000
END:VEVENT
");
    assert_eq!(
        project(&target(), None, RESOURCE, None, &floating),
        Err(unreadable("DTSTART"))
    );
    let berlin: Tz = "Europe/Berlin".parse().expect("zone");
    let read = project(&target(), Some(berlin), RESOURCE, None, &floating).expect("floating");
    assert_eq!(
        read.upsert.event.time,
        EventTime::Timed {
            starts_at: at("2026-03-05T14:00:00Z"),
            ends_at: at("2026-03-05T15:00:00Z"),
            time_zone: Some("Europe/Berlin".into()),
        }
    );
    let unknown = ics("BEGIN:VEVENT
UID:odd@example.com
DTSTART;TZID=Somewhere/Else:20260305T150000
DTEND;TZID=Somewhere/Else:20260305T160000
END:VEVENT
");
    assert_eq!(
        project(&target(), None, RESOURCE, None, &unknown),
        Err(unreadable("DTSTART"))
    );
    assert_eq!(
        project(&target(), None, RESOURCE, None, "not a calendar"),
        Err(unreadable("VCALENDAR"))
    );
}

#[test]
fn attendees_answers_and_alarms_are_read() {
    let text = ics("BEGIN:VEVENT
UID:review@example.com
DTSTART:20260306T100000Z
DTEND:20260306T110000Z
ORGANIZER;CN=Ada Example:mailto:Ada@example.com
ATTENDEE;CN=Ada Example;PARTSTAT=ACCEPTED:mailto:ada@example.com
ATTENDEE;PARTSTAT=TENTATIVE;ROLE=OPT-PARTICIPANT:mailto:bo@example.com
ATTENDEE:mailto:cy@example.com
BEGIN:VALARM
ACTION:DISPLAY
TRIGGER:-PT10M
END:VALARM
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("event");
    let event = &projection.upsert.event;
    assert_eq!(event.organizer_email.as_deref(), Some("ada@example.com"));
    let answers: Vec<_> = event
        .attendees
        .iter()
        .map(|a| (a.email.as_str(), a.response_status, a.is_organizer, a.is_optional))
        .collect();
    assert_eq!(
        answers,
        vec![
            ("ada@example.com", AttendeeResponseStatus::Accepted, true, false),
            ("bo@example.com", AttendeeResponseStatus::Tentative, false, true),
            ("cy@example.com", AttendeeResponseStatus::NeedsAction, false, false),
        ]
    );
    assert_eq!(
        event.reminders,
        EventReminders {
            use_default: false,
            overrides: vec![EventReminderOverride {
                method: "popup".into(),
                minutes: 10,
            }],
        }
    );
}

#[test]
fn occurrences_outside_the_window_are_not_stored() {
    let text = ics("BEGIN:VEVENT
UID:old@example.com
DTSTART:20250101T100000Z
DTEND:20250101T110000Z
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("event");
    assert!(projection.upsert.occurrences.is_empty());
}

#[test]
fn a_mozilla_zone_name_and_a_repeated_hour_are_placed() {
    let text = ics("BEGIN:VEVENT
UID:moz@example.com
DTSTART;TZID=/mozilla.org/20050126_1/Europe/Berlin:20260310T093000
DTEND;TZID=/mozilla.org/20050126_1/Europe/Berlin:20260310T101500
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("mozilla zone");
    assert_eq!(starts(&projection)[0].1, at("2026-03-10T08:30:00Z"));
    // New York repeats 01:30 on 2026-11-01: the first one is meant.
    let mut late = target();
    late.range.starts_at = at("2026-10-01T00:00:00Z");
    late.range.ends_at = at("2026-12-01T00:00:00Z");
    let fold = ics("BEGIN:VEVENT
UID:fold@example.com
DTSTART;TZID=America/New_York:20261101T013000
DTEND;TZID=America/New_York:20261101T020000
END:VEVENT
");
    let projection = project(&late, None, RESOURCE, None, &fold).expect("repeated hour");
    assert_eq!(starts(&projection)[0].1, at("2026-11-01T05:30:00Z"));
}

#[test]
fn an_all_day_series_repeats_by_date() {
    let text = ics("BEGIN:VEVENT
UID:bins@example.com
DTSTART;VALUE=DATE:20260302
DTEND;VALUE=DATE:20260303
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Bins
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("all-day series");
    let days: Vec<_> = projection
        .upsert
        .occurrences
        .iter()
        .map(|o| match &o.time {
            EventTime::AllDay { start_date, end_date } => (*start_date, *end_date),
            EventTime::Timed { .. } => panic!("all-day expected"),
        })
        .collect();
    assert_eq!(
        days,
        vec![
            (date("2026-03-02"), date("2026-03-03")),
            (date("2026-03-09"), date("2026-03-10")),
            (date("2026-03-16"), date("2026-03-17")),
        ]
    );
}

#[test]
fn a_series_ending_on_a_local_until_keeps_its_last_occurrence() {
    for until in ["20260316T090000", "20260316"] {
        let text = ics(&format!("BEGIN:VEVENT
UID:until@example.com
DTSTART;TZID=America/New_York:20260302T090000
DTEND;TZID=America/New_York:20260302T091500
RRULE:FREQ=WEEKLY;UNTIL={until}
END:VEVENT
"));
        let projection = project(&target(), None, RESOURCE, None, &text).expect("local until");
        assert_eq!(starts(&projection).len(), 3, "UNTIL={until}");
    }
}

#[test]
fn a_moved_occurrence_quewd_cannot_place_is_left_out_alone() {
    let text = ics("BEGIN:VEVENT
UID:move@example.com
DTSTART;TZID=Europe/Berlin:20260302T090000
DTEND;TZID=Europe/Berlin:20260302T100000
RRULE:FREQ=WEEKLY;COUNT=3
END:VEVENT
BEGIN:VEVENT
UID:move@example.com
RECURRENCE-ID;TZID=Nowhere/Land:20260309T090000
DTSTART;TZID=Europe/Berlin:20260309T110000
DTEND;TZID=Europe/Berlin:20260309T120000
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("the series still reads");
    assert_eq!(projection.skipped.len(), 1);
    assert_eq!(starts(&projection).len(), 3, "the series keeps its occurrences");
}

#[test]
fn a_windows_zone_name_is_placed() {
    let text = ics("BEGIN:VEVENT
UID:outlook@example.com
DTSTART;TZID=W. Europe Standard Time:20260310T093000
DTEND;TZID=W. Europe Standard Time:20260310T101500
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("windows zone");
    assert_eq!(starts(&projection)[0].1, at("2026-03-10T08:30:00Z"));
}

#[test]
fn an_invitation_to_one_occurrence_shows_as_that_occurrence() {
    let text = ics("BEGIN:VEVENT
UID:their-series@example.com
RECURRENCE-ID;TZID=Europe/Berlin:20260309T090000
DTSTAMP:20260301T080000Z
DTSTART;TZID=Europe/Berlin:20260309T110000
DTEND;TZID=Europe/Berlin:20260309T120000
SUMMARY:Planning
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("override only");
    assert_eq!(projection.upsert.event.title, "Planning");
    assert_eq!(
        starts(&projection).into_iter().map(|(_, s, e)| (s, e)).collect::<Vec<_>>(),
        vec![(at("2026-03-09T10:00:00Z"), at("2026-03-09T11:00:00Z"))]
    );
}

#[test]
fn a_time_daylight_saving_skips_moves_past_the_jump() {
    // New York skips 02:00-03:00 on 2026-03-08.
    let text = ics("BEGIN:VEVENT
UID:gap@example.com
DTSTART;TZID=America/New_York:20260308T023000
DTEND;TZID=America/New_York:20260308T033000
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("gap time");
    assert_eq!(starts(&projection)[0].1, at("2026-03-08T07:30:00Z"));
}

#[test]
fn a_utc_series_with_a_local_until_keeps_its_last_occurrence() {
    let text = ics("BEGIN:VEVENT
UID:utc@example.com
DTSTART:20260302T090000Z
DTEND:20260302T091500Z
RRULE:FREQ=WEEKLY;UNTIL=20260316T090000
END:VEVENT
");
    let projection = project(&target(), None, RESOURCE, None, &text).expect("utc series");
    assert_eq!(starts(&projection).len(), 3);
}

#[test]
fn an_event_without_any_stamp_reads_the_same_every_time() {
    let text = ics("BEGIN:VEVENT
UID:nostamp@example.com
DTSTART:20260310T090000Z
DTEND:20260310T100000Z
END:VEVENT
");
    let first = project(&target(), None, RESOURCE, None, &text).expect("event");
    let again = project(&target(), None, RESOURCE, None, &text).expect("event");
    assert_eq!(first.upsert.event.updated_at, again.upsert.event.updated_at);
}
