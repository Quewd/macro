//! iCloud calendar sync end to end against the database, with CalDAV faked
//! behind the reader port and the real iCalendar normalizer.
use super::*;
use crate::domain::icloud::*;
use crate::domain::models::ProviderCalendarTarget;
use crate::domain::ports::{CalendarProviderError, CalendarProviderErrorKind, CalendarRefreshNotifier};
use crate::outbound::icloud::reader::reads;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

const HOME: &str = "https://caldav.example.com/1/calendars/home/";
const WORK: &str = "https://caldav.example.com/1/calendars/work/";
const NEW_YORK: chrono_tz::Tz = chrono_tz::America::New_York;

#[derive(Default)]
struct Icloud {
    calendars: Vec<IcloudCalendarInfo>,
    /// Resource URL to (calendar URL, iCalendar text).
    events: BTreeMap<String, (String, String)>,
    /// Each change after the first listing: (version, changed, removed).
    history: Vec<(u32, Vec<String>, Vec<String>)>,
    version: u32,
    expire_tokens: bool,
    refuse_password: bool,
    /// Calls that fail as a passing fault before any other answer.
    transient_failures: u32,
    /// Collections listed but not described.
    undescribed: Vec<String>,
    /// A full listing comes this many resources per page.
    page_size: Option<usize>,
    /// Resources a multiget leaves out of its answer.
    omit: Vec<String>,
}

#[derive(Clone, Default)]
struct FakeCaldav(Arc<Mutex<Icloud>>);

impl FakeCaldav {
    fn put(&self, calendar: &str, name: &str, ics: String) -> String {
        let url = format!("{calendar}{name}.ics");
        let mut state = self.0.lock().unwrap();
        state.version += 1;
        let version = state.version;
        state.history.push((version, vec![url.clone()], vec![]));
        state.events.insert(url.clone(), (calendar.to_owned(), ics));
        url
    }
    fn delete(&self, url: &str) {
        let mut state = self.0.lock().unwrap();
        state.version += 1;
        let version = state.version;
        state.history.push((version, vec![], vec![url.to_owned()]));
        state.events.remove(url);
    }
    /// Gone with no trace in the history: only a full listing notices.
    fn lose(&self, url: &str) {
        self.0.lock().unwrap().events.remove(url);
    }
    /// The fault configured for the next call, if any.
    fn fault(state: &mut Icloud) -> Option<CalendarProviderError> {
        if state.transient_failures > 0 {
            state.transient_failures -= 1;
            return Some(CalendarProviderError::new(CalendarProviderErrorKind::Transient, "busy"));
        }
        state.refuse_password.then(Self::refused)
    }
    fn refused() -> CalendarProviderError {
        CalendarProviderError::new(CalendarProviderErrorKind::ReauthRequired, "refused")
    }
}

impl IcloudCalendarReader for FakeCaldav {
    async fn calendars(
        &self,
        _: CalendarGrantBinding,
    ) -> Result<IcloudDiscovery, CalendarProviderError> {
        let mut state = self.0.lock().unwrap();
        if let Some(fault) = Self::fault(&mut state) {
            return Err(fault);
        }
        Ok(IcloudDiscovery {
            calendars: state.calendars.clone(),
            undescribed: state.undescribed.clone(),
        })
    }
    async fn changes(
        &self,
        _: CalendarGrantBinding,
        calendar: &str,
        token: Option<&str>,
    ) -> Result<IcloudChanges, CalendarProviderError> {
        let mut state = self.0.lock().unwrap();
        if let Some(fault) = Self::fault(&mut state) {
            return Err(fault);
        }
        let in_calendar = |url: &String| url.starts_with(calendar);
        // A paged full listing: "page:<offset>" asks for the rest.
        let offset = match token {
            None => Some(0),
            Some(token) => token.strip_prefix("page:").map(|n| n.parse::<usize>().unwrap()),
        };
        if let Some(offset) = offset {
            let all: Vec<String> = state.events.keys().filter(|u| in_calendar(u)).cloned().collect();
            let size = state.page_size.unwrap_or(usize::MAX);
            let end = offset.saturating_add(size).min(all.len());
            let truncated = end < all.len();
            return Ok(IcloudChanges {
                changed: all[offset..end].to_vec(),
                removed: vec![],
                token: if truncated { format!("page:{end}") } else { state.version.to_string() },
                truncated,
            });
        }
        let (changed, removed) = match token {
            None => unreachable!("a full listing is paged above"),
            Some(_) if state.expire_tokens => {
                return Err(CalendarProviderError::new(
                    CalendarProviderErrorKind::SyncTokenExpired,
                    "expired",
                ));
            }
            Some(token) => {
                let since: u32 = token.parse().unwrap();
                let mut changed = vec![];
                let mut removed = vec![];
                for (version, c, r) in &state.history {
                    if *version > since {
                        changed.extend(c.iter().filter(|u| in_calendar(u) && state.events.contains_key(*u)).cloned());
                        removed.extend(r.iter().filter(|u| in_calendar(u)).cloned());
                    }
                }
                (changed, removed)
            }
        };
        Ok(IcloudChanges {
            changed,
            removed,
            token: state.version.to_string(),
            truncated: false,
        })
    }
    async fn events(
        &self,
        _: CalendarGrantBinding,
        target: &ProviderCalendarTarget,
        calendar_zone: Option<&str>,
        urls: &[String],
    ) -> Result<Vec<(String, IcloudEventRead)>, CalendarProviderError> {
        let resources = {
            let state = self.0.lock().unwrap();
            urls.iter()
                .filter(|url| !state.omit.contains(url))
                .map(|url| match state.events.get(url) {
                    Some((_, ics)) => icloud_calendar::Fetched::Found(icloud_calendar::EventResource {
                        // The server may encode an href another way.
                        url: url.replace('@', "%40"),
                        etag: Some("\"1\"".into()),
                        ics: ics.clone(),
                    }),
                    None => icloud_calendar::Fetched::Gone { url: url.clone() },
                })
                .collect()
        };
        let zone = calendar_zone.and_then(|z| z.parse().ok());
        Ok(reads(target, zone, urls, resources))
    }
}

#[derive(Clone, Default)]
struct Refreshes(Arc<Mutex<usize>>);

impl CalendarRefreshNotifier for Refreshes {
    async fn calendar_changed(&self, _: &str, _: Uuid, _: bool) {
        *self.0.lock().unwrap() += 1;
    }
    async fn join_request_answered(&self, _: &str, _: Uuid) {}
}

fn info(url: &str, name: &str, color: &str, order: i32) -> IcloudCalendarInfo {
    IcloudCalendarInfo {
        url: url.into(),
        name: name.into(),
        color: Some(color.into()),
        time_zone: Some("America/New_York".into()),
        order: Some(order),
    }
}

/// A day next week, inside every sync window.
fn next_week() -> chrono::NaiveDate {
    (Utc::now() + Duration::days(7)).with_timezone(&NEW_YORK).date_naive()
}

fn local(date: chrono::NaiveDate, hour: u32) -> String {
    format!("{}T{hour:02}0000", date.format("%Y%m%d"))
}

fn zoned_event(uid: &str, summary: &str, hour: u32) -> String {
    format!(
        "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Test//EN\r\nBEGIN:VEVENT\r\nUID:{uid}\r\nDTSTAMP:20260101T000000Z\r\n\
SUMMARY:{summary}\r\nDTSTART;TZID=America/New_York:{}\r\nDTEND;TZID=America/New_York:{}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n",
        local(next_week(), hour),
        local(next_week(), hour + 1)
    )
}

fn new_york(hour: u32) -> DateTime<Utc> {
    next_week()
        .and_hms_opt(hour, 0, 0)
        .unwrap()
        .and_local_timezone(NEW_YORK)
        .unwrap()
        .with_timezone(&Utc)
}

struct Fixture {
    pool: PgPool,
    repo: PgCalendarRepository,
    caldav: FakeCaldav,
    sync: IcloudCalendarSync<PgCalendarRepository, FakeCaldav, Refreshes>,
    link: Uuid,
    owner: String,
}

async fn fixture(pool: PgPool) -> Fixture {
    let owner = "macro|icloud-owner@example.com".to_owned();
    insert_user(&pool, &owner).await;
    let link = insert_link(&pool, &owner).await;
    sqlx::query!("UPDATE email_links SET provider='ICLOUD',sync_generation=1,grant_generation=1,is_sync_active=true WHERE id=$1",link)
        .execute(&pool).await.unwrap();
    let repo = PgCalendarRepository::new(pool.clone());
    let caldav = FakeCaldav::default();
    caldav.0.lock().unwrap().calendars = vec![
        info(HOME, "Home", "#FF2968", 1),
        info(WORK, "Work", "#1BADF8", 2),
    ];
    let sync = IcloudCalendarSync::new(repo.clone(), caldav.clone(), Refreshes::default());
    Fixture { pool, repo, caldav, sync, link, owner }
}

impl Fixture {
    /// Runs claims until nothing is due.
    async fn settle(&self) {
        for _ in 0..50 {
            if !self.sync.run_once().await.unwrap() {
                return;
            }
        }
        panic!("iCloud sync never settled");
    }
    /// Every row due now, the discovery too, backoffs skipped.
    async fn all_due(&self) {
        sqlx::query!("UPDATE calendar_icloud_work SET next_run_at=now()")
            .execute(&self.pool).await.unwrap();
    }
    async fn due_again(&self) {
        sqlx::query!("UPDATE calendar_icloud_work SET next_run_at=now() WHERE calendar_id IS NOT NULL")
            .execute(&self.pool).await.unwrap();
    }
    /// (calendar name, title, start) of every imported iCloud event.
    async fn events(&self) -> Vec<(String, String, Option<DateTime<Utc>>)> {
        sqlx::query!(
            r#"SELECT c.name,e.title,e.starts_at FROM calendar_event_sources s JOIN calendar_events e ON e.id=s.event_id
            JOIN calendars c ON c.id=s.calendar_id WHERE s.source_kind='icloud' AND e.owner_id=$1 ORDER BY c.name,e.title"#,
            self.owner
        )
        .fetch_all(&self.pool)
        .await
        .unwrap()
        .into_iter()
        .map(|r| (r.name, r.title, r.starts_at))
        .collect()
    }
    async fn account_status(&self) -> String {
        sqlx::query_scalar!("SELECT sync_status FROM calendar_accounts WHERE email_link_id=$1", self.link)
            .fetch_one(&self.pool).await.unwrap()
    }
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn an_icloud_link_shows_its_calendars_and_events_at_their_real_times(pool: PgPool) {
    let f = fixture(pool).await;
    f.caldav.put(HOME, "dentist", zoned_event("dentist@example.com", "Dentist", 9));
    f.caldav.put(WORK, "standup", zoned_event("standup@example.com", "Standup", 14));

    f.settle().await;

    let calendars = sqlx::query!(
        "SELECT c.name,c.color,c.is_primary,c.access_role,c.synced_at IS NOT NULL AS \"synced!\",a.provider FROM calendars c JOIN calendar_accounts a ON a.id=c.account_id WHERE a.email_link_id=$1 ORDER BY c.name",
        f.link
    )
    .fetch_all(&f.pool)
    .await
    .unwrap();
    let seen: Vec<_> = calendars
        .iter()
        .map(|c| (c.name.as_str(), c.color.as_deref(), c.is_primary, c.access_role.as_deref(), c.synced, c.provider.as_str()))
        .collect();
    assert_eq!(
        seen,
        [
            ("Home", Some("#FF2968"), true, Some("reader"), true, "icloud"),
            ("Work", Some("#1BADF8"), false, Some("reader"), true, "icloud"),
        ],
        "connecting iCloud Mail brings every calendar, named and coloured, read-only"
    );
    assert_eq!(
        f.events().await,
        [
            ("Home".into(), "Dentist".into(), Some(new_york(9))),
            ("Work".into(), "Standup".into(), Some(new_york(14))),
        ],
        "each event at its New York time"
    );
    assert_eq!(f.account_status().await, "ready");
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn changes_arrive_by_token_and_an_expired_token_lists_everything_again(pool: PgPool) {
    let f = fixture(pool).await;
    let dentist = f.caldav.put(HOME, "dentist", zoned_event("dentist@example.com", "Dentist", 9));
    let lunch = f.caldav.put(HOME, "lunch", zoned_event("lunch@example.com", "Lunch", 12));
    f.settle().await;

    f.caldav.put(HOME, "dentist", zoned_event("dentist@example.com", "Dentist moved", 10));
    f.caldav.delete(&lunch);
    f.due_again().await;
    f.settle().await;
    assert_eq!(
        f.events().await,
        [("Home".into(), "Dentist moved".into(), Some(new_york(10)))],
        "an edit and a deletion arrive through the sync token"
    );

    f.caldav.lose(&dentist);
    f.caldav.0.lock().unwrap().expire_tokens = true;
    f.due_again().await;
    f.settle().await;
    f.caldav.0.lock().unwrap().expire_tokens = false;
    assert_eq!(
        f.events().await,
        vec![],
        "an expired token lists the calendar again, which retires what iCloud no longer has"
    );
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_refused_password_asks_for_reconnection_and_a_disconnect_removes_the_calendars(
    pool: PgPool,
) {
    let f = fixture(pool).await;
    f.caldav.put(HOME, "dentist", zoned_event("dentist@example.com", "Dentist", 9));
    f.settle().await;

    f.caldav.0.lock().unwrap().refuse_password = true;
    f.due_again().await;
    f.settle().await;
    assert_eq!(f.account_status().await, "ready", "one refusal can be Apple's blip");
    for _ in 0..3 {
        f.all_due().await;
        f.settle().await;
    }
    assert_eq!(f.account_status().await, "reauth_required", "refusals in a row ask for a reconnect");
    assert_eq!(f.events().await.len(), 1, "a refused password keeps what was imported");

    // A new password (a reconnect advances the link's grant generation).
    f.caldav.0.lock().unwrap().refuse_password = false;
    sqlx::query!("UPDATE email_links SET grant_generation=2 WHERE id=$1", f.link)
        .execute(&f.pool).await.unwrap();
    f.settle().await;
    assert_eq!(f.account_status().await, "ready", "a reconnect resumes the sync");

    f.repo
        .disconnect_provider_calendar(&f.owner, f.link)
        .await
        .unwrap()
        .expect("the owner disconnects the calendar");
    f.settle().await;
    assert_eq!(f.events().await, vec![], "a disconnect removes the events");
    let live = sqlx::query_scalar!(
        r#"SELECT count(*) AS "n!" FROM calendars c JOIN calendar_accounts a ON a.id=c.account_id WHERE a.email_link_id=$1 AND NOT c.is_deleted"#,
        f.link
    )
    .fetch_one(&f.pool)
    .await
    .unwrap();
    assert_eq!(live, 0, "and its calendars, which the sync does not bring back");
    assert_eq!(f.account_status().await, "disabled");
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_lease_from_an_old_password_cannot_write(pool: PgPool) {
    let f = fixture(pool).await;
    f.settle().await;
    f.due_again().await;
    let lease = f
        .repo
        .claim_icloud_calendar(Uuid::now_v7(), OccurrenceRange::maintenance_horizon(Utc::now()))
        .await
        .unwrap()
        .expect("a calendar round is due");
    sqlx::query!("UPDATE email_links SET grant_generation=2 WHERE id=$1", f.link)
        .execute(&f.pool).await.unwrap();
    let listed = IcloudProgress::Listed(IcloudChanges {
        changed: vec![],
        removed: vec![],
        token: "1".into(),
        truncated: false,
    });
    assert!(f.repo.checkpoint_icloud_calendar(&lease, listed).await.is_err());
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_large_calendar_imports_over_several_claims_and_keeps_every_event(pool: PgPool) {
    let f = fixture(pool).await;
    let count = BATCHES_PER_CLAIM * IMPORT_BATCH + 7;
    for n in 0..count {
        // An '@' in the name: iCloud may answer with it percent-encoded.
        f.caldav.put(HOME, &format!("e{n}@example.com"), zoned_event(&format!("e{n}@example.com"), &format!("Event {n:04}"), 9));
    }
    f.settle().await;
    assert_eq!(f.events().await.len(), count, "a yielded first import resumes and retires nothing");
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn an_empty_calendar_listing_keeps_the_calendars(pool: PgPool) {
    let f = fixture(pool).await;
    f.caldav.put(HOME, "dentist", zoned_event("dentist@example.com", "Dentist", 9));
    f.settle().await;
    f.caldav.0.lock().unwrap().calendars.clear();
    f.all_due().await;
    f.settle().await;
    assert_eq!(f.events().await.len(), 1, "an empty listing is a fault, not a deletion");
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_listing_in_pages_keeps_every_event_through_a_full_relist(pool: PgPool) {
    let f = fixture(pool).await;
    f.caldav.0.lock().unwrap().page_size = Some(2);
    for n in 0..5 {
        f.caldav.put(HOME, &format!("p{n}"), zoned_event(&format!("p{n}@example.com"), &format!("Paged {n}"), 9));
    }
    f.settle().await;
    assert_eq!(f.events().await.len(), 5, "every page is imported");
    // An expired token lists everything again, in pages: a full scan must
    // not retire what only a later page names.
    f.caldav.0.lock().unwrap().expire_tokens = true;
    f.due_again().await;
    f.settle().await;
    f.caldav.0.lock().unwrap().expire_tokens = false;
    assert_eq!(f.events().await.len(), 5, "a paged full listing retires nothing it lists");
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn an_event_icloud_keeps_leaving_out_is_passed_over_and_kept(pool: PgPool) {
    let f = fixture(pool).await;
    let stuck = f.caldav.put(HOME, "stuck", zoned_event("stuck@example.com", "Stuck", 9));
    f.caldav.put(HOME, "fine", zoned_event("fine@example.com", "Fine", 10));
    f.settle().await;
    assert_eq!(f.events().await.len(), 2);

    // Both change; iCloud answers for one only, every time.
    f.caldav.put(HOME, "stuck", zoned_event("stuck@example.com", "Stuck again", 9));
    f.caldav.put(HOME, "fine", zoned_event("fine@example.com", "Fine again", 10));
    f.caldav.0.lock().unwrap().omit = vec![stuck];
    for _ in 0..(OMITTED_RETRIES + 1) {
        f.all_due().await;
        f.settle().await;
    }
    let titles: Vec<String> = f.events().await.into_iter().map(|(_, title, _)| title).collect();
    assert_eq!(titles, vec!["Fine again".to_owned(), "Stuck".to_owned()], "passed over, kept as stored");
    let open = sqlx::query_scalar!(
        r#"SELECT count(*) AS "n!" FROM calendar_icloud_work WHERE calendar_id IS NOT NULL AND (listed OR cardinality(pending_urls)>0)"#
    )
    .fetch_one(&f.pool)
    .await
    .unwrap();
    assert_eq!(open, 0, "the round finished and its token advanced");
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn an_event_quewd_can_no_longer_read_keeps_its_stored_copy(pool: PgPool) {
    let f = fixture(pool).await;
    f.caldav.put(HOME, "dentist", zoned_event("dentist@example.com", "Dentist", 9));
    f.settle().await;
    let unreadable = zoned_event("dentist@example.com", "Dentist", 9).replace("America/New_York", "Nowhere/Land");
    f.caldav.put(HOME, "dentist", unreadable);
    f.due_again().await;
    f.settle().await;
    assert_eq!(f.events().await.len(), 1, "an unreadable change never deletes the event");
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_calendar_icloud_lists_without_describing_is_kept(pool: PgPool) {
    let f = fixture(pool).await;
    f.caldav.put(WORK, "review", zoned_event("review@example.com", "Review", 9));
    f.settle().await;
    {
        let mut state = f.caldav.0.lock().unwrap();
        state.calendars.retain(|c| c.url == HOME);
        state.undescribed = vec![WORK.to_owned()];
    }
    f.all_due().await;
    f.settle().await;
    assert_eq!(f.events().await.len(), 1, "the undescribed calendar keeps its events");
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn passing_faults_then_one_refusal_do_not_ask_for_a_reconnect(pool: PgPool) {
    let f = fixture(pool).await;
    f.settle().await;
    f.caldav.0.lock().unwrap().transient_failures = 2;
    f.all_due().await;
    f.settle().await;
    f.caldav.0.lock().unwrap().refuse_password = true;
    f.all_due().await;
    // One claim: one refusal.
    assert!(f.sync.run_once().await.unwrap());
    assert_eq!(f.account_status().await, "ready", "faults and one refusal are not a revoked password");
    // An answer in between starts the count again.
    f.caldav.0.lock().unwrap().refuse_password = false;
    f.all_due().await;
    f.settle().await;
    f.caldav.0.lock().unwrap().refuse_password = true;
    for _ in 0..2 {
        f.all_due().await;
        assert!(f.sync.run_once().await.unwrap());
    }
    assert_eq!(f.account_status().await, "ready", "two refusals after an answer are not three in a row");
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_deleted_calendar_fences_its_lease(pool: PgPool) {
    let f = fixture(pool).await;
    f.settle().await;
    f.due_again().await;
    let lease = f
        .repo
        .claim_icloud_calendar(Uuid::now_v7(), OccurrenceRange::maintenance_horizon(Utc::now()))
        .await
        .unwrap()
        .expect("a calendar round is due");
    let calendar = lease.target.as_ref().expect("a calendar lease").calendar_id;
    sqlx::query!("UPDATE calendars SET is_deleted=true WHERE id=$1", calendar)
        .execute(&f.pool).await.unwrap();
    assert!(f.repo.renew_icloud_calendar(&lease).await.is_err());
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn one_account_is_never_leased_twice(pool: PgPool) {
    let f = fixture(pool).await;
    f.settle().await;
    f.all_due().await;
    let horizon = OccurrenceRange::maintenance_horizon(Utc::now());
    let (a, b) = tokio::join!(
        f.repo.claim_icloud_calendar(Uuid::now_v7(), horizon.clone()),
        f.repo.claim_icloud_calendar(Uuid::now_v7(), horizon.clone()),
    );
    let leased = [a.unwrap(), b.unwrap()].into_iter().flatten().count();
    assert_eq!(leased, 1, "two workers racing get one lease between them");
    // The database itself refuses a second live lease on the account.
    let second = sqlx::query!(
        "UPDATE calendar_icloud_work SET lease_id=$1,lease_until=now()+interval '1 minute' WHERE lease_id IS NULL",
        Uuid::now_v7()
    )
    .execute(&f.pool)
    .await;
    assert!(second.unwrap_err().as_database_error().unwrap().is_unique_violation());
}
