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
    let listing = calendars_in(&home(), &listing).expect("calendars");
    assert!(listing.undescribed.is_empty());
    let calendars = listing.calendars;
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
            truncated: false,
        }
    );
}

#[test]
fn a_truncated_sync_report_says_so() {
    let calendar = home().join("home/").expect("url");
    let partial = r#"<d:multistatus xmlns:d="DAV:">
 <d:response><d:href>/123/calendars/home/a.ics</d:href>
  <d:propstat><d:prop><d:getetag>"e1"</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/123/calendars/home/</d:href><d:status>HTTP/1.1 507 Insufficient Storage</d:status></d:response>
 <d:sync-token>https://example.com/sync/7</d:sync-token>
</d:multistatus>"#;
    let page = sync_page_in(&calendar, partial).expect("page");
    assert!(page.truncated, "507 on the collection means more to list");
    assert_eq!(page.changed.len(), 1);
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
 <response><href>/123/calendars/home/c.ics</href>
  <propstat><prop><C:calendar-data/></prop><status>HTTP/1.1 500 Internal Server Error</status></propstat></response>
 <response><href>/123/calendars/home/d.ics</href><status>HTTP/1.1 403 Forbidden</status></response>
</multistatus>"#;

#[test]
fn a_multiget_returns_each_event_text_names_gone_ones_and_reports_failed_ones() {
    let calendar = home().join("home/").expect("url");
    let fetched = resources_in(&calendar, MULTIGET).expect("resources");
    assert_eq!(fetched.len(), 4, "{fetched:?}");
    let Fetched::Found(found) = &fetched[0] else {
        panic!("first is found: {fetched:?}");
    };
    assert_eq!(found.url, "https://p01-caldav.icloud.com/123/calendars/home/a.ics");
    assert_eq!(found.etag.as_deref(), Some("\"e1\""));
    assert!(found.ics.contains("SUMMARY:Tea & cake"));
    let url = |name: &str| format!("https://p01-caldav.icloud.com/123/calendars/home/{name}");
    assert_eq!(fetched[1], Fetched::Gone { url: url("b.ics") });
    assert_eq!(
        fetched[2],
        Fetched::Failed {
            url: url("c.ics"),
            status: Some(500)
        }
    );
    assert_eq!(
        fetched[3],
        Fetched::Failed {
            url: url("d.ics"),
            status: Some(403)
        }
    );
}

#[test]
fn one_resource_has_one_key_however_its_href_is_encoded() {
    assert_eq!(
        resource_key("https://p01-caldav.icloud.com/1/home/a%40example.com/1.ics"),
        resource_key("https://p01-caldav.icloud.com/1/home/a@example.com/1.ics"),
    );
    assert_ne!(
        resource_key("https://p01-caldav.icloud.com/1/home/a.ics"),
        resource_key("https://p01-caldav.icloud.com/1/home/b.ics"),
    );
}

#[test]
fn a_listing_entry_without_readable_properties_is_kept_aside_not_dropped() {
    let listing = xml::parse(
        r#"<multistatus xmlns="DAV:"><response><href>/123/calendars/home/</href>
        <propstat><prop><displayname/></prop><status>HTTP/1.1 500 Internal Server Error</status></propstat></response></multistatus>"#,
    )
    .expect("xml");
    let listing = calendars_in(&home(), &listing).expect("listing");
    assert!(listing.calendars.is_empty());
    assert_eq!(
        listing.undescribed,
        vec!["https://p01-caldav.icloud.com/123/calendars/home/".to_owned()]
    );
}

#[test]
fn an_href_has_one_spelling_however_the_server_encoded_it() {
    let at = |u: &str| canonical(Url::parse(u).expect("url"));
    assert_eq!(
        at("https://p01-caldav.icloud.com/1/home/a%40example.com/1.ics"),
        at("https://p01-caldav.icloud.com/1/home/a@example.com/1.ics"),
    );
    assert_eq!(
        at("https://p01-caldav.icloud.com/1/home/gone%20one.ics"),
        "https://p01-caldav.icloud.com/1/home/gone%20one.ics"
    );
    assert_eq!(
        at("https://p01-caldav.icloud.com/1/home/a%2Fb.ics"),
        "https://p01-caldav.icloud.com/1/home/a%2Fb.ics",
        "an encoded slash stays encoded"
    );
}

#[test]
fn unbalanced_xml_is_refused() {
    assert!(xml::parse("<a><b></a>").is_err());
    assert!(xml::parse("</a>").is_err());
    assert!(xml::parse("").is_err());
}

/// Against a real CalDAV server (Radicale in CI-like runs): set
/// `CALDAV_TEST_ROOT`, `CALDAV_TEST_USER` and `CALDAV_TEST_PASSWORD`, then
/// run with `--ignored`. It creates a calendar named `quewd-live` and three
/// events, lists them, reads them and follows a deletion by token.
#[tokio::test]
#[ignore = "needs a CalDAV server"]
// A test server's address and password, set by hand for a manual run; no
// app secret is involved.
#[allow(clippy::disallowed_methods)]
async fn a_live_server_lists_reads_and_follows_changes() {
    let var = |name: &str| std::env::var(name).unwrap_or_else(|_| panic!("{name} is not set"));
    let root = Url::parse(&var("CALDAV_TEST_ROOT")).expect("root");
    let user = var("CALDAV_TEST_USER");
    let password = var("CALDAV_TEST_PASSWORD");
    let login = icloud_mail::IcloudLogin::new(&user, &password).expect("login");
    let http = reqwest::Client::new();
    let calendar = root.join(&format!("{user}/quewd-live/")).expect("calendar url");
    let _ = http
        .delete(calendar.clone())
        .basic_auth(&user, Some(&password))
        .send()
        .await;
    let made = http
        .request(reqwest::Method::from_bytes(b"MKCALENDAR").expect("method"), calendar.clone())
        .basic_auth(&user, Some(&password))
        .send()
        .await
        .expect("mkcalendar");
    assert!(made.status().is_success(), "MKCALENDAR: {}", made.status());
    let put = |name: &str| {
        let url = calendar.join(name).expect("event url");
        let uid = name.trim_end_matches(".ics").replace("%40", "@");
        let body = format!(
            "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Quewd//Test//EN\r\nBEGIN:VEVENT\r\nUID:{uid}\r\nDTSTAMP:20260101T000000Z\r\nDTSTART:20260310T090000Z\r\nDTEND:20260310T100000Z\r\nSUMMARY:{uid}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
        );
        let request = http
            .put(url.clone())
            .basic_auth(&user, Some(&password))
            .header("Content-Type", "text/calendar; charset=utf-8")
            .body(body);
        async move {
            let response = request.send().await.expect("put");
            assert!(response.status().is_success(), "PUT {url}: {}", response.status());
            url.to_string()
        }
    };
    let a = put("a.ics").await;
    let b = put("b%40example.com.ics").await;
    let c = put("c.ics").await;

    let client = CaldavClient::new(CaldavEndpoint::at(root.clone())).expect("client");
    let calendars = client.calendars(&login).await.expect("discovery").calendars;
    let found = calendars
        .iter()
        .find(|cal| resource_key(&cal.url) == resource_key(calendar.as_str()))
        .unwrap_or_else(|| panic!("quewd-live not in {calendars:?}"));

    let first = client.sync(&login, &found.url, None).await.expect("first listing at depth 0");
    let mut listed: Vec<_> = first.changed.iter().filter_map(|m| resource_key(&m.url)).collect();
    listed.sort();
    let mut expected: Vec<_> = [&a, &b, &c].iter().filter_map(|u| resource_key(u)).collect();
    expected.sort();
    assert_eq!(listed, expected, "every event is listed once");
    assert!(!first.truncated);

    let missing = calendar.join("never.ics").expect("url").to_string();
    let urls: Vec<String> = first.changed.iter().map(|m| m.url.clone()).chain([missing.clone()]).collect();
    let fetched = client.multiget(&login, &found.url, &urls).await.expect("multiget");
    let found_count = fetched.iter().filter(|f| matches!(f, Fetched::Found(r) if r.ics.contains("BEGIN:VEVENT"))).count();
    assert_eq!(found_count, 3, "{fetched:?}");
    let gone: Vec<_> = fetched
        .iter()
        .filter_map(|f| match f {
            Fetched::Gone { url } => resource_key(url),
            Fetched::Found(_) | Fetched::Failed { .. } => None,
        })
        .collect();
    assert_eq!(gone, vec![resource_key(&missing).expect("key")], "only the missing one is gone");

    let deleted = http.delete(&c).basic_auth(&user, Some(&password)).send().await.expect("delete");
    assert!(deleted.status().is_success());
    let next = client
        .sync(&login, &found.url, Some(&first.token))
        .await
        .expect("listing by token");
    let removed: Vec<_> = next.removed.iter().filter_map(|u| resource_key(u)).collect();
    assert_eq!(removed, vec![resource_key(&c).expect("key")]);
    assert!(next.changed.is_empty(), "{next:?}");
    println!("live CalDAV ok: {} calendars, token {} -> {}", calendars.len(), first.token, next.token);
}

/// Serves one request with `body`, and hands back the request's head.
async fn serve_once(body: &'static str) -> (Url, tokio::task::JoinHandle<String>) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let root = Url::parse(&format!("http://{}/", listener.local_addr().expect("addr"))).expect("url");
    let served = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.expect("accept");
        let mut request = Vec::new();
        let mut chunk = [0u8; 4096];
        while !String::from_utf8_lossy(&request).contains("</d:sync-collection>") {
            let read = socket.read(&mut chunk).await.expect("read");
            if read == 0 {
                break;
            }
            request.extend_from_slice(&chunk[..read]);
        }
        let response = format!(
            "HTTP/1.1 207 Multi-Status\r\nContent-Type: application/xml\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        socket.write_all(response.as_bytes()).await.expect("write");
        String::from_utf8_lossy(&request).to_ascii_lowercase()
    });
    (root, served)
}

#[tokio::test]
async fn a_sync_report_asks_at_depth_zero() {
    let (root, served) = serve_once(SYNC).await;
    let client = CaldavClient::new(CaldavEndpoint::at(root.clone())).expect("client");
    let login = icloud_mail::IcloudLogin::new("someone@example.com", "abcd-efgh-ijkl-mnop").expect("login");
    let calendar = root.join("123/calendars/home/").expect("calendar");
    let page = client.sync(&login, calendar.as_str(), None).await.expect("page");
    assert_eq!(page.changed.len(), 1);
    let head = served.await.expect("served");
    assert!(head.starts_with("report "), "{head}");
    assert!(head.contains("\r\ndepth: 0\r\n"), "RFC 6578 asks depth 0: {head}");
}
