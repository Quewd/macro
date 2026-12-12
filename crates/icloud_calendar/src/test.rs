use url::Url;

use super::*;

fn home() -> Url {
    Url::parse("https://p01-caldav.icloud.com/123/calendars/").expect("url")
}

const LISTING: &str = r##"<?xml version="1.0" encoding="UTF-8"?>
<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:A="http://apple.com/ns/ical/">
 <response><href>/123/calendars/</href>
  <propstat><prop><resourcetype><collection/></resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat></response>
 <response><href>/123/calendars/home/</href>
  <propstat><prop>
   <resourcetype><collection/><C:calendar/></resourcetype>
   <displayname>Home &amp; Family</displayname>
   <A:calendar-color>#FF2968FF</A:calendar-color>
   <A:calendar-order>2</A:calendar-order>
   <C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set>
   <C:calendar-timezone>BEGIN:VCALENDAR
BEGIN:VTIMEZONE
TZID:Europe/Berlin
END:VTIMEZONE
END:VCALENDAR</C:calendar-timezone>
   <current-user-privilege-set><privilege><read/></privilege><privilege><write/></privilege></current-user-privilege-set>
  </prop><status>HTTP/1.1 200 OK</status></propstat></response>
 <response><href>/123/calendars/tasks/</href>
  <propstat><prop>
   <resourcetype><collection/><C:calendar/></resourcetype>
   <displayname>Reminders</displayname>
   <C:supported-calendar-component-set><C:comp name="VTODO"/></C:supported-calendar-component-set>
  </prop><status>HTTP/1.1 200 OK</status></propstat></response>
 <response><href>/123/calendars/holidays/</href>
  <propstat><prop>
   <resourcetype><collection/><C:calendar/></resourcetype>
   <displayname>Holidays</displayname>
   <current-user-privilege-set><privilege><read/></privilege></current-user-privilege-set>
  </prop><status>HTTP/1.1 200 OK</status></propstat>
  <propstat><prop><A:calendar-color/></prop><status>HTTP/1.1 404 Not Found</status></propstat></response>
 <response><href>/123/calendars/inbox/</href>
  <propstat><prop><resourcetype><collection/><C:schedule-inbox/></resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat></response>
</multistatus>"##;

#[test]
fn the_listing_keeps_only_event_calendars_with_their_name_colour_and_zone() {
    let listing = xml::parse(LISTING).expect("xml");
    let calendars = calendars_in(&home(), &listing).expect("calendars");
    assert_eq!(
        calendars,
        vec![
            Calendar {
                url: "https://p01-caldav.icloud.com/123/calendars/home/".into(),
                name: "Home & Family".into(),
                color: Some("#FF2968FF".into()),
                time_zone: Some("Europe/Berlin".into()),
                writable: true,
                order: Some(2),
            },
            Calendar {
                url: "https://p01-caldav.icloud.com/123/calendars/holidays/".into(),
                name: "Holidays".into(),
                color: None,
                time_zone: None,
                writable: false,
                order: None,
            },
        ]
    );
}

const SYNC: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<d:multistatus xmlns:d="DAV:">
 <d:response><d:href>/123/calendars/home/a.ics</d:href>
  <d:propstat><d:prop><d:getetag>"e1"</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/123/calendars/home/gone%20one.ics</d:href><d:status>HTTP/1.1 404 Not Found</d:status></d:response>
 <d:response><d:href>/123/calendars/home/</d:href>
  <d:propstat><d:prop><d:getetag>"c"</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:sync-token>https://example.com/sync/42</d:sync-token>
</d:multistatus>"#;

#[test]
fn a_sync_report_lists_changes_removals_and_the_next_token() {
    let calendar = home().join("home/").expect("url");
    let page = sync_page_in(&calendar, SYNC).expect("page");
    assert_eq!(
        page,
        SyncPage {
            changed: vec![Member {
                url: "https://p01-caldav.icloud.com/123/calendars/home/a.ics".into(),
                etag: Some("\"e1\"".into()),
            }],
            removed: vec!["https://p01-caldav.icloud.com/123/calendars/home/gone%20one.ics".into()],
            token: "https://example.com/sync/42".into(),
        }
    );
}

#[test]
fn a_sync_report_without_a_token_is_unreadable() {
    let calendar = home().join("home/").expect("url");
    let missing = r#"<multistatus xmlns="DAV:"></multistatus>"#;
    assert!(matches!(
        sync_page_in(&calendar, missing),
        Err(CaldavError::Malformed(_))
    ));
}

const MULTIGET: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
 <response><href>/123/calendars/home/a.ics</href>
  <propstat><prop><getetag>"e1"</getetag><C:calendar-data><![CDATA[BEGIN:VCALENDAR
BEGIN:VEVENT
UID:a@example.com
SUMMARY:Tea & cake
END:VEVENT
END:VCALENDAR
]]></C:calendar-data></prop><status>HTTP/1.1 200 OK</status></propstat></response>
 <response><href>/123/calendars/home/b.ics</href><status>HTTP/1.1 404 Not Found</status></response>
</multistatus>"#;

#[test]
fn a_multiget_returns_each_event_text_and_leaves_out_gone_ones() {
    let calendar = home().join("home/").expect("url");
    let resources = resources_in(&calendar, MULTIGET).expect("resources");
    assert_eq!(resources.len(), 1);
    assert_eq!(
        resources[0].url,
        "https://p01-caldav.icloud.com/123/calendars/home/a.ics"
    );
    assert_eq!(resources[0].etag.as_deref(), Some("\"e1\""));
    assert!(resources[0].ics.contains("SUMMARY:Tea & cake"));
}

#[test]
fn unbalanced_xml_is_refused() {
    assert!(xml::parse("<a><b></a>").is_err());
    assert!(xml::parse("</a>").is_err());
    assert!(xml::parse("").is_err());
}
