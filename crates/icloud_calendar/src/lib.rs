//! iCloud Calendar over CalDAV with the app-specific password iCloud Mail
//! already holds: the calendars of an account, the changes to one calendar
//! since a sync token (RFC 6578), and the iCalendar text of chosen events.
#![deny(missing_docs)]

use std::time::Duration;

pub use icloud_mail::IcloudLogin;
use reqwest::{Method, StatusCode};
use url::Url;

pub mod xml;
#[cfg(test)]
mod test;

/// iCloud's CalDAV entry point; an account's calendars live on the host its
/// calendar home names.
pub const CALDAV_ORIGIN: &str = "https://caldav.icloud.com/";

/// How long one CalDAV request may take.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);

/// Most events one `calendar-multiget` asks for.
pub const MULTIGET_LIMIT: usize = 50;

/// Where CalDAV requests go: iCloud, or a local server in tests.
#[derive(Clone, Debug)]
pub struct CaldavEndpoint(Url);

impl CaldavEndpoint {
    /// iCloud Calendar.
    pub fn icloud() -> Self {
        // Built once at startup from a constant.
        Self(Url::parse(CALDAV_ORIGIN).expect("constant CalDAV URL"))
    }

    /// Another CalDAV server's root, for a local test double only.
    pub fn at(root: Url) -> Self {
        Self(root)
    }
}

/// Why a CalDAV request failed.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum CaldavError {
    /// The server refused the address and app-specific password.
    #[error("iCloud refused the address or app-specific password")]
    Rejected,
    /// The sync token is no longer valid; list the calendar again from none.
    #[error("the calendar's sync token expired")]
    TokenExpired,
    /// The server refused the request with this 4xx status.
    #[error("the CalDAV server refused the request with HTTP {0}")]
    Refused(u16),
    /// The calendar or event is gone.
    #[error("not found on the CalDAV server")]
    NotFound,
    /// Unreachable, throttled or a server error; retrying may work.
    #[error("iCloud Calendar is unavailable: {0}")]
    Unavailable(String),
    /// The server answered something Quewd cannot read.
    #[error("unreadable CalDAV response: {0}")]
    Malformed(String),
}

/// One event calendar of the account.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Calendar {
    /// Its collection URL, absolute.
    pub url: String,
    /// The name the user gave it.
    pub name: String,
    /// Its colour as Apple stores it (`#RRGGBB` or `#RRGGBBAA`).
    pub color: Option<String>,
    /// The `TZID` of its default time zone, when it names one.
    pub time_zone: Option<String>,
    /// Whether the account may change its events.
    pub writable: bool,
    /// Apple's ordering of the calendar in its own lists.
    pub order: Option<i32>,
}

/// One event resource a sync round lists as changed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Member {
    /// Its URL, absolute.
    pub url: String,
    /// Its entity tag: a new one means new content.
    pub etag: Option<String>,
}

/// What changed in a calendar since a sync token.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyncPage {
    /// Added or changed event resources.
    pub changed: Vec<Member>,
    /// URLs of removed event resources.
    pub removed: Vec<String>,
    /// The token to ask from next time.
    pub token: String,
    /// The server listed only part of the changes (`507` on the collection):
    /// ask again from `token` for the rest.
    pub truncated: bool,
}

/// One event resource's iCalendar text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EventResource {
    /// Its URL, absolute.
    pub url: String,
    /// Its entity tag.
    pub etag: Option<String>,
    /// The `VCALENDAR` text.
    pub ics: String,
}

/// What a `calendar-multiget` said of one requested event.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Fetched {
    /// The event, with its text.
    Found(EventResource),
    /// The server says it is gone (`404`).
    Gone {
        /// Its URL, absolute.
        url: String,
    },
    /// The server answered for it without its text: refused (`403`),
    /// failed (`5xx`) or left the data out. Neither found nor gone.
    Failed {
        /// Its URL, absolute.
        url: String,
        /// The status it gave, when it gave one.
        status: Option<u16>,
    },
}

/// A calendar home's listing.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Listing {
    /// The event calendars.
    pub calendars: Vec<Calendar>,
    /// Collections the server listed but could not describe: perhaps
    /// calendars, so nothing at these URLs may be called gone.
    pub undescribed: Vec<String>,
}

/// The form two hrefs of one resource share however each was encoded: the
/// percent-decoded path.
pub fn resource_key(url: &str) -> Option<String> {
    let url = Url::parse(url).ok()?;
    urlencoding::decode(url.path()).ok().map(|path| path.into_owned())
}

/// One spelling of a resource's URL whichever way the server encoded its
/// href, so the same event is never listed twice.
pub fn canonical(mut url: Url) -> String {
    let path = url.path().to_owned();
    // An encoded slash would become a path separator: keep that one as sent.
    if !path.to_ascii_lowercase().contains("%2f")
        && let Ok(decoded) = urlencoding::decode(&path)
    {
        url.set_path(&decoded);
    }
    url.to_string()
}

/// A CalDAV client. Cheap to clone; one per process.
#[derive(Clone, Debug)]
pub struct CaldavClient {
    http: reqwest::Client,
    endpoint: CaldavEndpoint,
}

const PRINCIPAL: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>"#;

const HOME: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>"#;

const CALENDARS: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/">
<d:prop><d:resourcetype/><d:displayname/><d:current-user-privilege-set/><c:supported-calendar-component-set/><c:calendar-timezone/><a:calendar-color/><a:calendar-order/></d:prop>
</d:propfind>"#;

impl CaldavClient {
    /// A client for `endpoint`.
    pub fn new(endpoint: CaldavEndpoint) -> Result<Self, CaldavError> {
        let http = reqwest::Client::builder()
            .timeout(REQUEST_TIMEOUT)
            .build()
            .map_err(|error| CaldavError::Unavailable(error.to_string()))?;
        Ok(Self { http, endpoint })
    }

    /// Every calendar of the account that holds events.
    pub async fn calendars(&self, login: &IcloudLogin) -> Result<Listing, CaldavError> {
        let root = self.endpoint.0.clone();
        let found = self.propfind(login, &root, "0", PRINCIPAL).await?;
        let principal = href_in(&found, "current-user-principal")?;
        let principal = join(&root, &principal)?;
        let found = self.propfind(login, &principal, "0", HOME).await?;
        let home = join(&principal, &href_in(&found, "calendar-home-set")?)?;
        let listing = self.propfind(login, &home, "1", CALENDARS).await?;
        calendars_in(&home, &listing)
    }

    /// The changes to the calendar at `calendar` since `token`, or every
    /// event when `token` is `None`.
    pub async fn sync(
        &self,
        login: &IcloudLogin,
        calendar: &str,
        token: Option<&str>,
    ) -> Result<SyncPage, CaldavError> {
        let url = parse_url(calendar)?;
        let body = format!(
            r#"<?xml version="1.0" encoding="utf-8"?>
<d:sync-collection xmlns:d="DAV:"><d:sync-token>{}</d:sync-token><d:sync-level>1</d:sync-level><d:prop><d:getetag/></d:prop></d:sync-collection>"#,
            quick_xml::escape::escape(token.unwrap_or(""))
        );
        // RFC 6578 defines sync-collection at depth 0; the body's
        // sync-level says how deep it lists.
        let response = self.send(login, "REPORT", &url, "0", body).await;
        let text = match response {
            // A server that no longer knows the token says so with 403, 409
            // or 410 and a `valid-sync-token` precondition.
            Err(CaldavError::Refused(403 | 409 | 410)) if token.is_some() => {
                return Err(CaldavError::TokenExpired);
            }
            other => other?,
        };
        sync_page_in(&url, &text)
    }

    /// The iCalendar text of the events at `urls`, in the calendar at
    /// `calendar`; at most [`MULTIGET_LIMIT`] at a time. An event the server
    /// neither returned nor called gone is left out.
    pub async fn multiget(
        &self,
        login: &IcloudLogin,
        calendar: &str,
        urls: &[String],
    ) -> Result<Vec<Fetched>, CaldavError> {
        let url = parse_url(calendar)?;
        let mut hrefs = String::new();
        for event in urls.iter().take(MULTIGET_LIMIT) {
            let path = parse_url(event)?;
            hrefs.push_str("<d:href>");
            hrefs.push_str(&quick_xml::escape::escape(path.path()));
            hrefs.push_str("</d:href>");
        }
        let body = format!(
            r#"<?xml version="1.0" encoding="utf-8"?>
<c:calendar-multiget xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop>{hrefs}</c:calendar-multiget>"#
        );
        let text = self.send(login, "REPORT", &url, "1", body).await?;
        resources_in(&url, &text)
    }

    async fn propfind(
        &self,
        login: &IcloudLogin,
        url: &Url,
        depth: &str,
        body: &str,
    ) -> Result<xml::Element, CaldavError> {
        let text = self
            .send(login, "PROPFIND", url, depth, body.to_owned())
            .await?;
        xml::parse(&text).map_err(|error| CaldavError::Malformed(error.0))
    }

    async fn send(
        &self,
        login: &IcloudLogin,
        method: &str,
        url: &Url,
        depth: &str,
        body: String,
    ) -> Result<String, CaldavError> {
        let method = Method::from_bytes(method.as_bytes())
            .map_err(|error| CaldavError::Malformed(error.to_string()))?;
        // Apple is a third party: no Quewd trace headers go to it.
        let response = self
            .http
            .request(method, url.clone())
            .basic_auth(&login.address, Some(login.password.expose()))
            .header("Depth", depth)
            .header("Content-Type", "application/xml; charset=utf-8")
            .body(body)
            .send()
            .await
            .map_err(|error| CaldavError::Unavailable(error.without_url().to_string()))?;
        let status = response.status();
        match status {
            StatusCode::UNAUTHORIZED => return Err(CaldavError::Rejected),
            StatusCode::NOT_FOUND => return Err(CaldavError::NotFound),
            status if status.is_success() => {}
            status if status.is_client_error() && status != StatusCode::TOO_MANY_REQUESTS => {
                return Err(CaldavError::Refused(status.as_u16()));
            }
            status => return Err(CaldavError::Unavailable(format!("HTTP {status}"))),
        }
        response
            .text()
            .await
            .map_err(|error| CaldavError::Unavailable(error.without_url().to_string()))
    }
}

fn parse_url(value: &str) -> Result<Url, CaldavError> {
    Url::parse(value).map_err(|error| CaldavError::Malformed(error.to_string()))
}

fn join(base: &Url, href: &str) -> Result<Url, CaldavError> {
    base.join(href)
        .map_err(|error| CaldavError::Malformed(error.to_string()))
}

/// The `href` inside the first property with this name.
fn href_in(multistatus: &xml::Element, property: &str) -> Result<String, CaldavError> {
    multistatus
        .find(property)
        .and_then(|found| found.child_text("href"))
        .map(str::to_owned)
        .ok_or_else(|| CaldavError::Malformed(format!("no {property}")))
}

/// Whether a `propstat` reports success.
fn ok_status(propstat: &xml::Element) -> bool {
    propstat
        .child_text("status")
        .is_some_and(|status| status.split_whitespace().nth(1) == Some("200"))
}

/// The event calendars a depth-1 listing of the calendar home names.
pub fn calendars_in(home: &Url, listing: &xml::Element) -> Result<Listing, CaldavError> {
    let mut calendars = Vec::new();
    let mut undescribed = Vec::new();
    for response in listing.all("response") {
        let Some(href) = response.child_text("href") else {
            continue;
        };
        let Some(props) = response
            .all("propstat")
            .filter(|propstat| ok_status(propstat))
            .find_map(|propstat| propstat.child("prop"))
        else {
            // A collection the server could not describe may be a calendar:
            // calling it gone would delete its events.
            undescribed.push(join(home, href)?.to_string());
            continue;
        };
        let is_calendar = props
            .child("resourcetype")
            .is_some_and(|kind| kind.child("calendar").is_some());
        // A collection that says nothing of its components holds events.
        let holds_events = props
            .child("supported-calendar-component-set")
            .is_none_or(has_vevent);
        if !is_calendar || !holds_events {
            continue;
        }
        let url = join(home, href)?;
        let name = props
            .child_text("displayname")
            .map(str::to_owned)
            .unwrap_or_else(|| last_segment(&url));
        let writable = props.child("current-user-privilege-set").is_none_or(|set| {
            set.all("privilege").any(|privilege| {
                privilege
                    .children
                    .iter()
                    .any(|grant| matches!(grant.name.as_str(), "write" | "write-content" | "all"))
            })
        });
        calendars.push(Calendar {
            url: url.to_string(),
            name,
            color: props.child_text("calendar-color").map(str::to_owned),
            time_zone: props.child_text("calendar-timezone").and_then(tzid),
            writable,
            order: props
                .child_text("calendar-order")
                .and_then(|order| order.parse().ok()),
        });
    }
    Ok(Listing {
        calendars,
        undescribed,
    })
}

/// Whether a `supported-calendar-component-set` names `VEVENT`; an empty
/// set says nothing, so it counts as holding events.
fn has_vevent(set: &xml::Element) -> bool {
    let mut comps = set.all("comp").peekable();
    comps.peek().is_none()
        || comps.any(|comp| comp.attribute("name").is_some_and(|name| name.eq_ignore_ascii_case("VEVENT")))
}

fn last_segment(url: &Url) -> String {
    url.path_segments()
        .and_then(|mut segments| segments.rfind(|segment| !segment.is_empty()))
        .unwrap_or("Calendar")
        .to_owned()
}

/// The `TZID` of the first `VTIMEZONE` in a `calendar-timezone` value.
fn tzid(ics: &str) -> Option<String> {
    ics.lines()
        .map(str::trim)
        .find_map(|line| line.strip_prefix("TZID:"))
        .map(|id| id.trim().to_owned())
        .filter(|id| !id.is_empty())
}

/// The changes a `sync-collection` report lists.
pub fn sync_page_in(calendar: &Url, document: &str) -> Result<SyncPage, CaldavError> {
    let multistatus =
        xml::parse(document).map_err(|error| CaldavError::Malformed(error.0))?;
    let token = multistatus
        .child_text("sync-token")
        .ok_or_else(|| CaldavError::Malformed("no sync-token".into()))?
        .to_owned();
    let mut changed = Vec::new();
    let mut removed = Vec::new();
    let mut truncated = false;
    for response in multistatus.all("response") {
        let Some(href) = response.child_text("href") else {
            continue;
        };
        let url = join(calendar, href)?;
        if url.path().trim_end_matches('/') == calendar.path().trim_end_matches('/') {
            // RFC 6578 3.6: the collection itself with 507 means the server
            // listed only part of the changes.
            truncated |= response
                .child_text("status")
                .is_some_and(|status| status.split_whitespace().nth(1) == Some("507"));
            continue;
        }
        let gone = response
            .child_text("status")
            .is_some_and(|status| status.split_whitespace().nth(1) == Some("404"));
        if gone {
            removed.push(canonical(url));
            continue;
        }
        let etag = response
            .all("propstat")
            .filter(|propstat| ok_status(propstat))
            .find_map(|propstat| propstat.child("prop")?.child_text("getetag"))
            .map(str::to_owned);
        changed.push(Member {
            url: canonical(url),
            etag,
        });
    }
    Ok(SyncPage {
        changed,
        removed,
        token,
        truncated,
    })
}

/// The events a `calendar-multiget` report returns.
pub fn resources_in(calendar: &Url, document: &str) -> Result<Vec<Fetched>, CaldavError> {
    let multistatus =
        xml::parse(document).map_err(|error| CaldavError::Malformed(error.0))?;
    let mut fetched = Vec::new();
    for response in multistatus.all("response") {
        let Some(href) = response.child_text("href") else {
            continue;
        };
        let url = canonical(join(calendar, href)?);
        // A gone event is a 404 on the response or on its only propstat.
        let gone = response
            .child_text("status")
            .into_iter()
            .chain(response.all("propstat").filter_map(|p| p.child_text("status")))
            .any(|status| status.split_whitespace().nth(1) == Some("404"))
            && !response.all("propstat").any(ok_status);
        if gone {
            fetched.push(Fetched::Gone { url });
            continue;
        }
        let text = response
            .all("propstat")
            .filter(|propstat| ok_status(propstat))
            .filter_map(|propstat| propstat.child("prop"))
            .find_map(|props| Some((props, props.child("calendar-data")?.text.clone())));
        let Some((props, ics)) = text else {
            let status = response
                .child_text("status")
                .into_iter()
                .chain(response.all("propstat").filter_map(|p| p.child_text("status")))
                .find_map(|status| status.split_whitespace().nth(1)?.parse().ok());
            fetched.push(Fetched::Failed { url, status });
            continue;
        };
        fetched.push(Fetched::Found(EventResource {
            url,
            etag: props.child_text("getetag").map(str::to_owned),
            ics,
        }));
    }
    Ok(fetched)
}
