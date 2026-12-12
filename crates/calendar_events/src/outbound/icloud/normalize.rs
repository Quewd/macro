//! One iCloud event resource (`VCALENDAR` text) as a Quewd event: the
//! series or single event, its moved and cancelled occurrences, and the
//! occurrences inside the maintained window, expanded from its recurrence.

use std::{collections::BTreeMap, io::Cursor};

use chrono::{DateTime, Duration, NaiveDate, NaiveDateTime, TimeZone, Utc};
use chrono_tz::Tz;
use ical::{
    parser::ical::component::IcalAlarm,
    property::Property,
};
use rrule::RRuleSet;
use uuid::Uuid;

use crate::domain::models::{
    AttendeeResponseStatus, CalendarAttendee, CalendarEvent, CalendarEventOverride,
    CalendarEventSource, CalendarEventUpsert, CalendarOccurrence, EventReminderOverride,
    EventReminders, EventStart, EventStatus, EventTime, EventTransparency, EventType,
    EventVisibility, GuestPolicy, ProviderCalendarTarget, ProviderEventSource,
    ViewerCapabilities,
};

#[cfg(test)]
mod test;

/// Most occurrences one series expands to inside the window.
const MAX_OCCURRENCES: u16 = 2_000;
/// Longest event text Quewd reads.
pub const MAX_RESOURCE_BYTES: usize = 1024 * 1024;

/// The property Quewd could not read, such as `DTSTART` or `RRULE`. The sync
/// leaves the event out rather than show it at a time Quewd guessed.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("unreadable iCloud event: {field}")]
pub struct Unreadable {
    /// The iCalendar property, or `VCALENDAR` when the text is not iCalendar.
    pub field: String,
}

/// The IANA zone a `TZID` names: an IANA name, a Windows name as Outlook
/// writes it, or an IANA name behind a Mozilla-style
/// `/mozilla.org/20050126_1/Europe/Berlin` prefix.
fn iana(tzid: &str) -> Option<Tz> {
    let tzid = tzid.trim();
    tzid.trim_start_matches('/')
        .parse()
        .ok()
        .or_else(|| {
            let zones = super::windows_zones::WINDOWS_ZONES;
            let index = zones.binary_search_by(|(windows, _)| (*windows).cmp(tzid)).ok()?;
            zones[index].1.parse().ok()
        })
        .or_else(|| {
            tzid.match_indices('/')
                .find_map(|(at, _)| tzid.get(at + 1..)?.parse().ok())
        })
}

fn unreadable(field: &str) -> Unreadable {
    Unreadable {
        field: field.to_owned(),
    }
}

/// One event resource as Quewd stores it, and the moved occurrences it left out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IcloudProjection {
    /// What the calendar stores.
    pub upsert: CalendarEventUpsert,
    /// `RECURRENCE-ID`s of moved occurrences Quewd could not read; they are
    /// left out of the series rather than shown at the series' time.
    pub skipped: Vec<String>,
}

/// The event resource at `resource` (its CalDAV URL, the provider event id),
/// with entity tag `etag`, read for `target`. `calendar_zone` reads floating
/// times; without it a floating time is unreadable.
pub fn project(
    target: &ProviderCalendarTarget,
    calendar_zone: Option<Tz>,
    resource: &str,
    etag: Option<&str>,
    ics: &str,
) -> Result<IcloudProjection, Unreadable> {
    if ics.len() > MAX_RESOURCE_BYTES {
        return Err(unreadable("VCALENDAR"));
    }
    let calendar = ical::IcalParser::new(Cursor::new(ics.as_bytes()))
        .next()
        .ok_or_else(|| unreadable("VCALENDAR"))?
        .map_err(|_| unreadable("VCALENDAR"))?;
    let (masters, moved): (Vec<_>, Vec<_>) = calendar
        .events
        .into_iter()
        .partition(|event| property(&event.properties, "RECURRENCE-ID").is_none());
    // An invitation to one occurrence of someone else's series carries only
    // that occurrence: it shows as a single event at its own time.
    let (master, moved) = match masters.into_iter().next() {
        Some(master) => (master, moved),
        None => {
            let mut moved = moved.into_iter();
            let only = moved.next().ok_or_else(|| unreadable("VEVENT"))?;
            (only, Vec::new())
        }
    };
    let props = &master.properties;
    let zone = Zones {
        calendar: calendar_zone,
    };
    let uid = value(props, "UID")
        .filter(|uid| !uid.is_empty())
        .ok_or_else(|| unreadable("UID"))?;
    let time = zone.event_time(props)?;
    let recurrence_lines: Vec<String> = props
        .iter()
        .filter(|p| ["RRULE", "RDATE", "EXDATE"].iter().any(|n| p.name.eq_ignore_ascii_case(n)))
        .map(raw_property)
        .collect();
    // A fixed fallback, never the clock: the same text always reads the same.
    let updated = stamp(props, "LAST-MODIFIED")
        .or_else(|| stamp(props, "DTSTAMP"))
        .or_else(|| stamp(props, "CREATED"))
        .unwrap_or(DateTime::UNIX_EPOCH);
    let created = stamp(props, "CREATED").unwrap_or(updated);
    let event_id = Uuid::now_v7();
    let organizer = property(props, "ORGANIZER").and_then(mailto);
    let event = CalendarEvent {
        id: event_id,
        owner_id: target.owner_id.clone(),
        ical_uid: uid.to_owned(),
        calendar_id: Some(target.calendar_id),
        sources: vec![],
        title: text(props, "SUMMARY").unwrap_or_default(),
        description: text(props, "DESCRIPTION"),
        location: text(props, "LOCATION"),
        status: status(props).unwrap_or_default(),
        visibility: visibility(props).unwrap_or_default(),
        transparency: transparency(props).unwrap_or_default(),
        event_type: EventType::Default,
        time: time.clone(),
        recurrence_lines: recurrence_lines.clone(),
        organizer_email: organizer.clone(),
        organizer_name: property(props, "ORGANIZER")
            .and_then(|p| parameter(p, "CN"))
            .map(unescape),
        creator_email: None,
        creator_name: None,
        conference_url: None,
        conference_provider: None,
        sequence: sequence(props).unwrap_or(0),
        is_read_only: target.is_read_only,
        attendees: attendees(props, organizer.as_deref()),
        reminders: reminders(&master.alarms),
        guest_policy: GuestPolicy::default(),
        is_snapshot: false,
        viewer_can: ViewerCapabilities::NONE,
        created_at: created,
        updated_at: updated,
    };

    let mut occurrences = BTreeMap::new();
    if recurrence_lines
        .iter()
        .any(|line| line.starts_with("RRULE") || line.starts_with("RDATE"))
    {
        for start in zone.expand(props, &time, &recurrence_lines, target)? {
            let occurrence = shifted(&time, &start);
            if occurrence.overlaps(&target.range) {
                let key = start.event_start().occurrence_key();
                occurrences.insert(
                    key.clone(),
                    CalendarOccurrence {
                        event_id,
                        occurrence_key: key.clone(),
                        recurrence_id: Some(key),
                        time: occurrence,
                        is_cancelled: false,
                    },
                );
            }
        }
    } else if time.overlaps(&target.range) {
        let key = time.occurrence_key();
        occurrences.insert(
            key.clone(),
            CalendarOccurrence {
                event_id,
                occurrence_key: key,
                recurrence_id: None,
                time: time.clone(),
                is_cancelled: false,
            },
        );
    }

    let mut overrides = vec![];
    let mut skipped = vec![];
    for instance in moved {
        let props = &instance.properties;
        let raw_id = property(props, "RECURRENCE-ID").map(raw_property).unwrap_or_default();
        // A moved occurrence Quewd cannot place is left out on its own; the
        // rest of the series still shows.
        let Ok(original) = property(props, "RECURRENCE-ID")
            .ok_or_else(|| unreadable("RECURRENCE-ID"))
            .and_then(|p| zone.start(p))
            .map(|start| start.event_start())
        else {
            skipped.push(raw_id);
            continue;
        };
        let key = original.occurrence_key();
        occurrences.remove(&key);
        if status(props) == Some(EventStatus::Cancelled) {
            continue;
        }
        let Ok(moved_time) = zone.event_time(props) else {
            skipped.push(raw_id);
            continue;
        };
        let organizer = property(props, "ORGANIZER").and_then(mailto);
        overrides.push(CalendarEventOverride {
            reminders: (!instance.alarms.is_empty()).then(|| reminders(&instance.alarms)),
            automatic_decline: None,
            sequence: sequence(props),
            source_updated_at: stamp(props, "LAST-MODIFIED"),
            recurrence_id: key.clone(),
            original_time: original,
            time: moved_time.clone(),
            title: text(props, "SUMMARY"),
            description: text(props, "DESCRIPTION"),
            location: text(props, "LOCATION"),
            status: Some(status(props).unwrap_or_default()),
            visibility: visibility(props),
            transparency: transparency(props),
            attendees: Some(attendees(props, organizer.as_deref())),
        });
        if moved_time.overlaps(&target.range) {
            occurrences.insert(
                key.clone(),
                CalendarOccurrence {
                    event_id,
                    occurrence_key: key.clone(),
                    recurrence_id: Some(key),
                    time: moved_time,
                    is_cancelled: false,
                },
            );
        }
    }

    let upsert = CalendarEventUpsert {
        event,
        source: CalendarEventSource::Icloud(ProviderEventSource {
            automatic_decline: None,
            binding: target.binding,
            email_link_id: target.email_link_id,
            account_id: target.account_id,
            calendar_id: target.calendar_id,
            observed_access_role: target.observed_access_role.clone(),
            provider_event_id: resource.to_owned(),
            provider_recurring_event_id: None,
            provider_etag: etag.map(str::to_owned),
            raw_payload: serde_json::json!({ "ics": ics }),
        }),
        overrides,
        occurrences: occurrences.into_values().collect(),
    };
    Ok(IcloudProjection { upsert, skipped })
}

/// A start as iCalendar writes it.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Start {
    /// `VALUE=DATE`.
    Date(NaiveDate),
    /// An instant, with the zone it was written in when it named one.
    Instant(DateTime<Utc>, Option<Tz>),
}

impl Start {
    fn event_start(&self) -> EventStart {
        match self {
            Self::Date(date) => EventStart::AllDay(*date),
            Self::Instant(instant, _) => EventStart::Timed(*instant),
        }
    }
}

struct Zones {
    calendar: Option<Tz>,
}

impl Zones {
    fn start(&self, p: &Property) -> Result<Start, Unreadable> {
        let field = || unreadable(&p.name.to_ascii_uppercase());
        let raw = p.value.as_deref().map(str::trim).ok_or_else(field)?;
        if parameter(p, "VALUE").is_some_and(|v| v.eq_ignore_ascii_case("DATE")) || raw.len() == 8 {
            return NaiveDate::parse_from_str(raw, "%Y%m%d")
                .map(Start::Date)
                .map_err(|_| field());
        }
        let utc = raw.ends_with('Z');
        let local = NaiveDateTime::parse_from_str(raw.trim_end_matches('Z'), "%Y%m%dT%H%M%S")
            .map_err(|_| field())?;
        if utc {
            return Ok(Start::Instant(Utc.from_utc_datetime(&local), None));
        }
        // Never guess an unknown zone, or one side of a daylight-saving gap.
        let zone = match parameter(p, "TZID") {
            Some(tzid) => iana(tzid).ok_or_else(field)?,
            None => self.calendar.ok_or_else(field)?,
        };
        // RFC 5545 3.3.5: a time daylight saving repeats is its first
        // instance, and one it skips is read as that long after the jump.
        zone.from_local_datetime(&local)
            .earliest()
            .or_else(|| zone.from_local_datetime(&(local + Duration::hours(1))).earliest())
            .map(|instant| Start::Instant(instant.with_timezone(&Utc), Some(zone)))
            .ok_or_else(field)
    }

    fn event_time(&self, props: &[Property]) -> Result<EventTime, Unreadable> {
        let start = self.start(property(props, "DTSTART").ok_or_else(|| unreadable("DTSTART"))?)?;
        let end = match property(props, "DTEND") {
            Some(end) => Some(self.start(end)?),
            None => match value(props, "DURATION") {
                Some(raw) => Some(after(&start, raw).ok_or_else(|| unreadable("DURATION"))?),
                None => None,
            },
        };
        let time = match (start, end) {
            (Start::Date(start_date), None) => EventTime::AllDay {
                start_date,
                end_date: start_date.succ_opt().ok_or_else(|| unreadable("DTSTART"))?,
            },
            (Start::Date(start_date), Some(Start::Date(end_date))) => EventTime::AllDay {
                start_date,
                end_date,
            },
            (Start::Instant(starts_at, zone), None) => EventTime::Timed {
                starts_at,
                ends_at: starts_at,
                time_zone: self.display(zone),
            },
            (Start::Instant(starts_at, zone), Some(Start::Instant(ends_at, _))) => {
                EventTime::Timed {
                    starts_at,
                    ends_at,
                    time_zone: self.display(zone),
                }
            }
            _ => return Err(unreadable("DTEND")),
        };
        if !time.is_valid() {
            return Err(unreadable("DTEND"));
        }
        Ok(time)
    }

    fn display(&self, zone: Option<Tz>) -> Option<String> {
        zone.or(self.calendar).map(|zone| zone.name().to_owned())
    }

    /// The starts of a series' occurrences that can touch the target window.
    fn expand(
        &self,
        props: &[Property],
        time: &EventTime,
        lines: &[String],
        target: &ProviderCalendarTarget,
    ) -> Result<Vec<Start>, Unreadable> {
        let dtstart = property(props, "DTSTART").ok_or_else(|| unreadable("DTSTART"))?;
        let first = self.start(dtstart)?;
        // A floating start repeats in the calendar's zone, as it is read.
        let start_line = match &first {
            Start::Date(date) => format!("DTSTART;VALUE=DATE:{}", date.format("%Y%m%d")),
            Start::Instant(instant, Some(zone)) => format!(
                "DTSTART;TZID={}:{}",
                zone.name(),
                instant.with_timezone(zone).format("%Y%m%dT%H%M%S")
            ),
            Start::Instant(instant, None) => format!("DTSTART:{}", instant.format("%Y%m%dT%H%M%SZ")),
        };
        let lines: Vec<String> = match &first {
            Start::Instant(_, zone) => lines
                .iter()
                .map(|line| utc_until(line, zone.unwrap_or(Tz::UTC)))
                .collect(),
            Start::Date(_) => lines.to_vec(),
        };
        let mut rules: RRuleSet = format!("{start_line}\n{}", lines.join("\n"))
            .parse()
            .map_err(|_| unreadable("RRULE"))?;
        let length = match time {
            EventTime::Timed {
                starts_at, ends_at, ..
            } => *ends_at - *starts_at,
            EventTime::AllDay {
                start_date,
                end_date,
            } => *end_date - *start_date,
        };
        let margin = length + Duration::days(1);
        rules = rules
            .after((target.range.starts_at - margin).with_timezone(&rrule::Tz::UTC))
            .before((target.range.ends_at + Duration::days(1)).with_timezone(&rrule::Tz::UTC));
        Ok(rules
            .all(MAX_OCCURRENCES)
            .dates
            .into_iter()
            .map(|start| match first {
                Start::Date(_) => Start::Date(start.date_naive()),
                Start::Instant(_, zone) => Start::Instant(start.with_timezone(&Utc), zone),
            })
            .collect())
    }
}

/// A rule whose `UNTIL` some clients write in local time, given in UTC as
/// RFC 5545 asks of a timed series (`zone` is the series' zone, UTC for a
/// UTC series): a local date ends at its last second.
fn utc_until(line: &str, zone: Tz) -> String {
    let Some(rule) = line.strip_prefix("RRULE:") else {
        return line.to_owned();
    };
    let parts: Vec<String> = rule
        .split(';')
        .map(|part| {
            let Some(until) = part.strip_prefix("UNTIL=") else {
                return part.to_owned();
            };
            if until.ends_with('Z') {
                return part.to_owned();
            }
            let local = NaiveDateTime::parse_from_str(until, "%Y%m%dT%H%M%S").ok().or_else(|| {
                NaiveDate::parse_from_str(until, "%Y%m%d")
                    .ok()
                    .and_then(|date| date.and_hms_opt(23, 59, 59))
            });
            match local.and_then(|local| zone.from_local_datetime(&local).earliest()) {
                Some(instant) => format!(
                    "UNTIL={}",
                    instant.with_timezone(&Utc).format("%Y%m%dT%H%M%SZ")
                ),
                None => part.to_owned(),
            }
        })
        .collect();
    format!("RRULE:{}", parts.join(";"))
}

/// The series' time moved to start at `start`, keeping its length.
fn shifted(time: &EventTime, start: &Start) -> EventTime {
    match (time, start) {
        (
            EventTime::AllDay {
                start_date,
                end_date,
            },
            Start::Date(date),
        ) => EventTime::AllDay {
            start_date: *date,
            end_date: *date + (*end_date - *start_date),
        },
        (
            EventTime::Timed {
                starts_at,
                ends_at,
                time_zone,
            },
            Start::Instant(instant, _),
        ) => EventTime::Timed {
            starts_at: *instant,
            ends_at: *instant + (*ends_at - *starts_at),
            time_zone: time_zone.clone(),
        },
        _ => time.clone(),
    }
}

/// `start` plus an RFC 5545 duration: calendar days first, then elapsed time.
fn after(start: &Start, raw: &str) -> Option<Start> {
    let (negative, days, seconds) = duration(raw)?;
    if negative {
        return None;
    }
    match start {
        Start::Date(date) if seconds == 0 => date.checked_add_signed(Duration::days(days)).map(Start::Date),
        Start::Date(_) => None,
        Start::Instant(instant, zone) => {
            let shifted = match zone {
                Some(zone) => {
                    let local = instant.with_timezone(zone).naive_local() + Duration::days(days);
                    zone.from_local_datetime(&local).single()?.with_timezone(&Utc)
                }
                None => *instant + Duration::days(days),
            };
            Some(Start::Instant(shifted + Duration::seconds(seconds), *zone))
        }
    }
}

/// An RFC 5545 duration as (negative, days, seconds).
fn duration(raw: &str) -> Option<(bool, i64, i64)> {
    let raw = raw.trim();
    let (negative, raw) = match raw.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, raw.strip_prefix('+').unwrap_or(raw)),
    };
    let raw = raw.strip_prefix('P')?;
    let (mut days, mut seconds, mut number, mut timed, mut any) = (0i64, 0i64, String::new(), false, false);
    for c in raw.chars() {
        match c {
            '0'..='9' => number.push(c),
            'T' if !timed && number.is_empty() => timed = true,
            _ => {
                let n: i64 = number.parse().ok()?;
                number.clear();
                any = true;
                match (timed, c) {
                    (false, 'W') => days = days.checked_add(n.checked_mul(7)?)?,
                    (false, 'D') => days = days.checked_add(n)?,
                    (true, 'H') => seconds = seconds.checked_add(n.checked_mul(3600)?)?,
                    (true, 'M') => seconds = seconds.checked_add(n.checked_mul(60)?)?,
                    (true, 'S') => seconds = seconds.checked_add(n)?,
                    _ => return None,
                }
            }
        }
    }
    (any && number.is_empty() && days <= 3_660 && seconds <= 3_660 * 86_400)
        .then_some((negative, days, seconds))
}

fn property<'a>(props: &'a [Property], name: &str) -> Option<&'a Property> {
    props.iter().find(|p| p.name.eq_ignore_ascii_case(name))
}

fn value<'a>(props: &'a [Property], name: &str) -> Option<&'a str> {
    property(props, name).and_then(|p| p.value.as_deref())
}

fn text(props: &[Property], name: &str) -> Option<String> {
    value(props, name).map(unescape).filter(|text| !text.is_empty())
}

fn parameter<'a>(p: &'a Property, key: &str) -> Option<&'a str> {
    p.params
        .as_ref()?
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(key))?
        .1
        .first()
        .map(String::as_str)
}

fn raw_property(p: &Property) -> String {
    let mut raw = p.name.to_ascii_uppercase();
    for (name, values) in p.params.iter().flatten() {
        raw.push(';');
        raw.push_str(name);
        raw.push('=');
        raw.push_str(&values.join(","));
    }
    raw.push(':');
    raw.push_str(p.value.as_deref().unwrap_or_default());
    raw
}

fn unescape(text: &str) -> String {
    let mut chars = text.chars();
    let mut output = String::with_capacity(text.len());
    while let Some(c) = chars.next() {
        if c != '\\' {
            output.push(c);
            continue;
        }
        match chars.next() {
            Some('n' | 'N') => output.push('\n'),
            Some(c @ ('\\' | ',' | ';')) => output.push(c),
            Some(c) => {
                output.push('\\');
                output.push(c);
            }
            None => output.push('\\'),
        }
    }
    output
}

fn stamp(props: &[Property], name: &str) -> Option<DateTime<Utc>> {
    let raw = value(props, name)?.trim();
    NaiveDateTime::parse_from_str(raw.trim_end_matches('Z'), "%Y%m%dT%H%M%S")
        .ok()
        .map(|local| Utc.from_utc_datetime(&local))
}

fn sequence(props: &[Property]) -> Option<u32> {
    value(props, "SEQUENCE")?.trim().parse().ok()
}

fn status(props: &[Property]) -> Option<EventStatus> {
    Some(match value(props, "STATUS")?.trim().to_ascii_uppercase().as_str() {
        "CANCELLED" => EventStatus::Cancelled,
        "TENTATIVE" => EventStatus::Tentative,
        _ => EventStatus::Confirmed,
    })
}

fn visibility(props: &[Property]) -> Option<EventVisibility> {
    Some(match value(props, "CLASS")?.trim().to_ascii_uppercase().as_str() {
        "PRIVATE" => EventVisibility::Private,
        "CONFIDENTIAL" => EventVisibility::Confidential,
        "PUBLIC" => EventVisibility::Public,
        _ => EventVisibility::Default,
    })
}

fn transparency(props: &[Property]) -> Option<EventTransparency> {
    Some(
        if value(props, "TRANSP")?.trim().eq_ignore_ascii_case("TRANSPARENT") {
            EventTransparency::Transparent
        } else {
            EventTransparency::Opaque
        },
    )
}

/// The address of a `mailto:` calendar user, lowercased.
fn mailto(p: &Property) -> Option<String> {
    let raw = p.value.as_deref()?.trim();
    let (scheme, address) = raw.split_once(':')?;
    (scheme.eq_ignore_ascii_case("mailto") && address.contains('@'))
        .then(|| address.to_ascii_lowercase())
}

fn attendees(props: &[Property], organizer: Option<&str>) -> Vec<CalendarAttendee> {
    let mut attendees: Vec<CalendarAttendee> = props
        .iter()
        .filter(|p| p.name.eq_ignore_ascii_case("ATTENDEE"))
        .filter_map(|p| {
            let email = mailto(p)?;
            let is_organizer = organizer == Some(email.as_str());
            let response_status = match parameter(p, "PARTSTAT").map(str::to_ascii_uppercase).as_deref() {
                Some("ACCEPTED") => AttendeeResponseStatus::Accepted,
                Some("DECLINED") => AttendeeResponseStatus::Declined,
                Some("TENTATIVE") => AttendeeResponseStatus::Tentative,
                _ if is_organizer => AttendeeResponseStatus::Accepted,
                _ => AttendeeResponseStatus::NeedsAction,
            };
            Some(CalendarAttendee {
                email,
                display_name: parameter(p, "CN").map(unescape),
                response_status,
                is_organizer,
                is_optional: parameter(p, "ROLE")
                    .is_some_and(|role| role.eq_ignore_ascii_case("OPT-PARTICIPANT")),
                is_self: false,
                comment: None,
            })
        })
        .collect();
    let organizer_prop = property(props, "ORGANIZER");
    if !attendees.is_empty()
        && let Some(email) = organizer
        && !attendees.iter().any(|a| a.email == email)
    {
        attendees.push(CalendarAttendee {
            email: email.to_owned(),
            display_name: organizer_prop.and_then(|p| parameter(p, "CN")).map(unescape),
            response_status: AttendeeResponseStatus::Accepted,
            is_organizer: true,
            is_optional: false,
            is_self: false,
            comment: None,
        });
    }
    attendees
}

/// Display alarms that fire before the start, as popup reminders.
fn reminders(alarms: &[IcalAlarm]) -> EventReminders {
    let overrides = alarms
        .iter()
        .filter_map(|alarm| {
            let trigger = property(&alarm.properties, "TRIGGER")?;
            if parameter(trigger, "VALUE").is_some_and(|v| v.eq_ignore_ascii_case("DATE-TIME"))
                || parameter(trigger, "RELATED").is_some_and(|v| v.eq_ignore_ascii_case("END"))
            {
                return None;
            }
            let (negative, days, seconds) = duration(trigger.value.as_deref()?)?;
            let before = days * 86_400 + seconds;
            if !negative && before != 0 {
                return None;
            }
            Some(EventReminderOverride {
                method: "popup".into(),
                minutes: u32::try_from(before / 60).ok()?,
            })
        })
        .collect();
    EventReminders {
        use_default: false,
        overrides,
    }
}
