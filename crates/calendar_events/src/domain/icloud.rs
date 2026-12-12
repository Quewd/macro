//! iCloud Calendar sync over CalDAV: discovery of an account's calendars,
//! then rounds that list a calendar's changes since its sync token and import
//! them in small batches, each step durable before the next provider call.
//! Read-only: Quewd never writes to iCloud yet.

use super::{models::*, ports::*};
use rootcause::Report;
use uuid::Uuid;


/// Most event resources imported per step.
pub const IMPORT_BATCH: usize = 50;
/// Most import batches one claim takes before it lets other accounts run.
pub const BATCHES_PER_CLAIM: usize = 10;
/// Most pages of one change listing before the round gives up for now.
pub const MAX_LISTING_PAGES: usize = 200;
/// Failed tries of a batch before events iCloud keeps leaving out of its
/// answers are passed over (kept as stored, never retired).
pub const OMITTED_RETRIES: i32 = 3;
/// How soon a calendar's next round starts after one finishes.
pub const ICLOUD_ROUND_INTERVAL: chrono::Duration = chrono::Duration::seconds(300);
/// How soon an account's calendars are discovered again.
pub const ICLOUD_DISCOVERY_INTERVAL: chrono::Duration = chrono::Duration::seconds(900);

/// One lease on an account's discovery or one calendar's sync.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IcloudCalendarLease {
    /// Durable work row.
    pub id: Uuid,
    /// Compare-and-swap lease identity.
    pub lease_id: Uuid,
    /// The iCloud link and the generations its password was read under.
    pub binding: CalendarGrantBinding,
    /// Calendar account.
    pub account_id: Uuid,
    /// Owner of the imported events.
    pub owner_id: String,
    /// Absent for discovery; the calendar for a sync round.
    pub target: Option<ProviderCalendarTarget>,
    /// The calendar's IANA zone, which reads floating times.
    pub calendar_zone: Option<String>,
    /// Token of the last finished round; `None` lists every event.
    pub sync_token: Option<String>,
    /// Whether this round has listed its changes already.
    pub listed: bool,
    /// Resources the listed round has still to import.
    pub pending: Vec<String>,
    /// Failed tries since the row last made progress.
    pub attempts: i32,
}

/// One calendar of the account, as iCloud lists it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IcloudCalendarInfo {
    /// Collection URL: the provider calendar id.
    pub url: String,
    /// Its name.
    pub name: String,
    /// `#RRGGBB`, Apple's alpha dropped.
    pub color: Option<String>,
    /// IANA zone, when it names one Quewd knows.
    pub time_zone: Option<String>,
    /// Apple's ordering; the first is treated as the primary calendar.
    pub order: Option<i32>,
}

/// A calendar's changes since a token.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IcloudChanges {
    /// Added or changed resources.
    pub changed: Vec<String>,
    /// Removed resources.
    pub removed: Vec<String>,
    /// The token the round commits when it finishes, or the interim token
    /// to list the rest from when `truncated`.
    pub token: String,
    /// The server listed only part of the changes.
    pub truncated: bool,
}

/// What an account's calendar home lists.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct IcloudDiscovery {
    /// The event calendars.
    pub calendars: Vec<IcloudCalendarInfo>,
    /// Collections iCloud listed without describing them: perhaps
    /// calendars, so none of these is removed.
    pub undescribed: Vec<String>,
}

/// Adds one page of a change listing to the pages before it: a later page's
/// word on a resource wins, and each resource appears once.
pub fn merge_changes(into: &mut IcloudChanges, page: IcloudChanges) {
    for url in page.removed {
        into.changed.retain(|known| *known != url);
        if !into.removed.contains(&url) {
            into.removed.push(url);
        }
    }
    for url in page.changed {
        into.removed.retain(|known| *known != url);
        if !into.changed.contains(&url) {
            into.changed.push(url);
        }
    }
    into.token = page.token;
    into.truncated = page.truncated;
}

/// One resource read for import.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum IcloudEventRead {
    /// The event, normalized.
    Read(Box<CalendarEventUpsert>),
    /// iCloud has it, but Quewd cannot read it: passed over, and any
    /// stored copy stays as it was.
    Unreadable {
        /// The iCalendar property Quewd rejected.
        field: String,
    },
    /// iCloud no longer has it.
    Gone,
    /// iCloud answered without it, or refused it: neither read nor gone.
    Omitted,
}

/// CalDAV reads with normalized results. The adapter reads the link's
/// app-specific password for each binding.
pub trait IcloudCalendarReader: Send + Sync + 'static {
    /// Every event calendar of the account.
    fn calendars(
        &self,
        binding: CalendarGrantBinding,
    ) -> impl Future<Output = Result<IcloudDiscovery, CalendarProviderError>> + Send;
    /// One page of the changes since `token`, or of every event without one.
    /// An expired token is [`CalendarProviderErrorKind::SyncTokenExpired`].
    fn changes(
        &self,
        binding: CalendarGrantBinding,
        calendar: &str,
        token: Option<&str>,
    ) -> impl Future<Output = Result<IcloudChanges, CalendarProviderError>> + Send;
    /// The resources at `urls` (at most [`IMPORT_BATCH`]), each in order.
    fn events(
        &self,
        binding: CalendarGrantBinding,
        target: &ProviderCalendarTarget,
        calendar_zone: Option<&str>,
        urls: &[String],
    ) -> impl Future<Output = Result<Vec<(String, IcloudEventRead)>, CalendarProviderError>> + Send;
}

/// A durable step of a round.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum IcloudProgress {
    /// The round listed its changes: retire the removed, queue the changed.
    Listed(IcloudChanges),
    /// These resources are done: imported already, unreadable, or gone.
    Imported {
        /// Imported resources, removed from the queue.
        done: Vec<String>,
        /// Resources whose stored copy is retired.
        retired: Vec<String>,
    },
    /// The queue is empty: commit the token, and for a full listing retire
    /// every stored event it did not list.
    Finish,
    /// The token expired: list everything again.
    Reset,
    /// The claim used its share: release the lease, due again at once.
    Yield,
}

/// Calendar-owned persistence for iCloud sync.
pub trait IcloudCalendarRepository: CalendarRepository {
    /// Create accounts and work for active iCloud links, then lease one due row.
    fn claim_icloud_calendar(
        &self,
        lease_id: Uuid,
        range: OccurrenceRange,
    ) -> impl Future<Output = Result<Option<IcloudCalendarLease>, Report>> + Send;
    /// Extend a live lease, failing after disconnect or a new password.
    fn renew_icloud_calendar(
        &self,
        lease: &IcloudCalendarLease,
    ) -> impl Future<Output = Result<(), Report>> + Send;
    /// Store a discovery, retiring calendars iCloud no longer lists, and
    /// report whether anything changed.
    fn commit_icloud_calendars(
        &self,
        lease: &IcloudCalendarLease,
        discovery: IcloudDiscovery,
    ) -> impl Future<Output = Result<bool, Report>> + Send;
    /// Advance one leased step.
    fn checkpoint_icloud_calendar(
        &self,
        lease: &IcloudCalendarLease,
        progress: IcloudProgress,
    ) -> impl Future<Output = Result<(), Report>> + Send;
    /// Record a failure and release the lease for a later retry; a refused
    /// password marks the account for reconnection. Reports whether the
    /// calendar's sync error badge showed or changed.
    fn fail_icloud_calendar(
        &self,
        lease: &IcloudCalendarLease,
        kind: CalendarProviderErrorKind,
    ) -> impl Future<Output = Result<bool, Report>> + Send;
}

/// Discovery and sync rounds for iCloud calendars.
pub struct IcloudCalendarSync<R, P, N> {
    repository: R,
    provider: P,
    notifier: N,
}

impl<R: IcloudCalendarRepository, P: IcloudCalendarReader, N: CalendarRefreshNotifier>
    IcloudCalendarSync<R, P, N>
{
    /// Compose the use case.
    pub fn new(repository: R, provider: P, notifier: N) -> Self {
        Self {
            repository,
            provider,
            notifier,
        }
    }

    /// Claim and run one leased job; `false` when nothing was due.
    #[tracing::instrument(
        name = "calendar.icloud_sync",
        skip_all,
        fields(account_id = tracing::field::Empty, calendar_id = tracing::field::Empty)
    )]
    pub async fn run_once(&self) -> Result<bool, Report> {
        let Some(lease) = self
            .repository
            .claim_icloud_calendar(
                Uuid::now_v7(),
                OccurrenceRange::maintenance_horizon(chrono::Utc::now()),
            )
            .await?
        else {
            return Ok(false);
        };
        let span = tracing::Span::current();
        span.record("account_id", tracing::field::display(lease.account_id));
        if let Some(target) = &lease.target {
            span.record("calendar_id", tracing::field::display(target.calendar_id));
        }
        match self.run_claim(lease.clone()).await {
            Ok(changed) => {
                if changed {
                    self.notifier
                        .calendar_changed(&lease.owner_id, lease.binding.link_id, true)
                        .await;
                }
                Ok(true)
            }
            Err(Failure::Provider(error)) => {
                tracing::warn!(kind = ?error.kind(), "iCloud calendar sync step failed");
                // A retry of the same failure stays quiet, so an outage does
                // not refresh every viewer on every attempt.
                if self
                    .repository
                    .fail_icloud_calendar(&lease, error.kind())
                    .await?
                {
                    self.notifier
                        .calendar_changed(&lease.owner_id, lease.binding.link_id, true)
                        .await;
                }
                Ok(true)
            }
            Err(Failure::Storage(report)) => Err(report),
        }
    }

    /// Whether the claim changed what the owner's calendars show.
    async fn run_claim(&self, mut lease: IcloudCalendarLease) -> Result<bool, Failure> {
        let Some(target) = lease.target.clone() else {
            let discovery = self.provider.calendars(lease.binding).await?;
            // Every iCloud account has a calendar: an empty listing is a
            // server fault, and storing it would delete every calendar.
            if discovery.calendars.is_empty() {
                return Err(Failure::Provider(CalendarProviderError::new(
                    CalendarProviderErrorKind::Transient,
                    "iCloud listed no calendars",
                )));
            }
            return Ok(self
                .repository
                .commit_icloud_calendars(&lease, discovery)
                .await?);
        };
        if !lease.listed {
            // A server that lists only part of the changes (507) is asked
            // again from its interim token, the lease renewed between pages:
            // a full listing that stopped early would retire every event
            // past the first part.
            let mut changes = IcloudChanges {
                changed: vec![],
                removed: vec![],
                token: String::new(),
                truncated: false,
            };
            let mut token = lease.sync_token.clone();
            for page in 0.. {
                if page == MAX_LISTING_PAGES {
                    return Err(Failure::Provider(CalendarProviderError::new(
                        CalendarProviderErrorKind::Transient,
                        "iCloud kept truncating the calendar's change listing",
                    )));
                }
                if page > 0 {
                    self.repository.renew_icloud_calendar(&lease).await?;
                }
                let listed = match self
                    .provider
                    .changes(lease.binding, &target.provider_calendar_id, token.as_deref())
                    .await
                {
                    Err(error) if error.kind() == CalendarProviderErrorKind::SyncTokenExpired => {
                        self.repository
                            .checkpoint_icloud_calendar(&lease, IcloudProgress::Reset)
                            .await?;
                        return Ok(false);
                    }
                    other => other?,
                };
                merge_changes(&mut changes, listed);
                if !changes.truncated {
                    break;
                }
                token = Some(changes.token.clone());
            }
            let changed = !changes.changed.is_empty() || !changes.removed.is_empty();
            lease.pending = changes.changed.clone();
            self.repository
                .checkpoint_icloud_calendar(&lease, IcloudProgress::Listed(changes))
                .await?;
            lease.listed = true;
            if !changed {
                self.repository
                    .checkpoint_icloud_calendar(&lease, IcloudProgress::Finish)
                    .await?;
                return Ok(false);
            }
        }
        let mut batches = 0;
        while !lease.pending.is_empty() {
            if batches == BATCHES_PER_CLAIM {
                // A large first import resumes on a later claim, so one
                // calendar never holds the loop every account shares.
                self.repository
                    .checkpoint_icloud_calendar(&lease, IcloudProgress::Yield)
                    .await?;
                return Ok(true);
            }
            batches += 1;
            self.repository.renew_icloud_calendar(&lease).await?;
            let batch: Vec<String> = lease.pending.iter().take(IMPORT_BATCH).cloned().collect();
            let reads = self
                .provider
                .events(
                    lease.binding,
                    &target,
                    lease.calendar_zone.as_deref(),
                    &batch,
                )
                .await?;
            // An event iCloud leaves out is asked for again on later tries;
            // one it keeps leaving out is passed over, kept as stored, so
            // one bad resource never holds the calendar's token back.
            let omitted = reads
                .iter()
                .filter(|(_, read)| matches!(read, IcloudEventRead::Omitted))
                .count();
            if omitted > 0 && lease.attempts < OMITTED_RETRIES {
                return Err(Failure::Provider(CalendarProviderError::new(
                    CalendarProviderErrorKind::Transient,
                    "iCloud left events out of its answer",
                )));
            }
            if omitted > 0 {
                tracing::warn!(omitted, "iCloud kept leaving events out; they were passed over");
            }
            let mut retired = vec![];
            for (url, read) in reads {
                match read {
                    IcloudEventRead::Read(upsert) => {
                        self.repository
                            .upsert_event(CalendarEventWrite::IcloudSync {
                                lease: Box::new(lease.clone()),
                                upsert: *upsert,
                            })
                            .await?;
                    }
                    IcloudEventRead::Unreadable { field } => {
                        tracing::info!(%field, "an iCloud event Quewd cannot read was kept as stored");
                    }
                    IcloudEventRead::Omitted => {}
                    IcloudEventRead::Gone => retired.push(url),
                }
            }
            self.repository
                .checkpoint_icloud_calendar(
                    &lease,
                    IcloudProgress::Imported {
                        done: batch.clone(),
                        retired,
                    },
                )
                .await?;
            lease.pending.retain(|url| !batch.contains(url));
            lease.attempts = 0;
        }
        self.repository
            .checkpoint_icloud_calendar(&lease, IcloudProgress::Finish)
            .await?;
        Ok(true)
    }
}

/// Why a claim stopped: the provider (recorded on the work row) or storage.
enum Failure {
    Provider(CalendarProviderError),
    Storage(Report),
}

impl From<CalendarProviderError> for Failure {
    fn from(error: CalendarProviderError) -> Self {
        Self::Provider(error)
    }
}

impl From<Report> for Failure {
    fn from(report: Report) -> Self {
        Self::Storage(report)
    }
}

#[cfg(test)]
mod test;
