//! iCloud calendar work: fenced by the link's generations, which a reconnect
//! or a new app-specific password advances.
use super::*;
use crate::domain::icloud::*;
use crate::domain::models::ProviderCalendarTarget;
use crate::domain::ports::CalendarProviderErrorKind;


/// Links whose calendar accounts one claim creates at most.
const NEW_ACCOUNTS_PER_CLAIM: i64 = 20;

/// The password worked: the next refusal counts from one again.
async fn refusals_cleared(tx: &mut Transaction<'_, Postgres>, account_id: Uuid) -> Result<(), Report> {
    sqlx::query!(
        "UPDATE calendar_icloud_work SET auth_refusals=0 WHERE account_id=$1 AND calendar_id IS NULL AND auth_refusals<>0",
        account_id
    )
    .execute(&mut **tx)
    .await
    .map_err(report)?;
    Ok(())
}

/// Refusals of the password in a row before the owner is asked to reconnect.
const REAUTH_AFTER_REFUSALS: i32 = 3;

pub(super) async fn fence(
    tx: &mut Transaction<'_, Postgres>,
    lease: &IcloudCalendarLease,
) -> Result<(), Report> {
    let row = sqlx::query!(
        r#"SELECT w.id FROM calendar_icloud_work w JOIN calendar_accounts a ON a.id=w.account_id
        JOIN email_links l ON l.id=a.email_link_id
        WHERE w.id=$1 AND w.lease_id=$2 AND w.lease_until>now() AND w.sync_generation=$3 AND w.grant_generation=$4
          AND a.id=$5 AND a.email_link_id=$6 AND a.provider='icloud' AND a.sync_status NOT IN ('disabled','reauth_required')
          AND l.provider='ICLOUD' AND l.is_sync_active AND l.sync_generation=$3 AND l.grant_generation=$4
          AND(w.calendar_id IS NULL OR EXISTS(SELECT 1 FROM calendars c WHERE c.id=w.calendar_id AND NOT c.is_deleted))
        FOR UPDATE OF w,l"#,
        lease.id,
        lease.lease_id,
        lease.binding.sync_generation,
        lease.binding.grant_generation,
        lease.account_id,
        lease.binding.link_id,
    )
    .fetch_optional(&mut **tx)
    .await
    .map_err(report)?;
    if row.is_none() {
        return Err(rootcause::report!("iCloud calendar lease is no longer active"));
    }
    Ok(())
}

/// Remove the iCloud sources of `calendar_id` at `urls`, or every one not in
/// `keep` when it is given.
async fn retire_sources(
    tx: &mut Transaction<'_, Postgres>,
    log: &mut ChangeLogBatch,
    calendar_id: Uuid,
    urls: &[String],
    keep: Option<&[String]>,
) -> Result<(), Report> {
    let ids = match keep {
        None => sqlx::query_scalar!(
            r#"WITH removed AS(DELETE FROM calendar_event_sources WHERE source_kind='icloud' AND calendar_id=$1
                AND provider_event_id=ANY($2::text[]) RETURNING event_id)
            SELECT DISTINCT event_id AS "event_id!" FROM removed"#,
            calendar_id,
            urls
        )
        .fetch_all(&mut **tx)
        .await
        .map_err(report)?,
        Some(keep) => sqlx::query_scalar!(
            r#"WITH removed AS(DELETE FROM calendar_event_sources WHERE source_kind='icloud' AND calendar_id=$1
                AND NOT(provider_event_id=ANY($2::text[])) RETURNING event_id)
            SELECT DISTINCT event_id AS "event_id!" FROM removed"#,
            calendar_id,
            keep
        )
        .fetch_all(&mut **tx)
        .await
        .map_err(report)?,
    };
    for id in ids {
        restore_best_source_or_delete(tx, log, id).await?;
    }
    Ok(())
}

async fn reset_scan(tx: &mut Transaction<'_, Postgres>, id: Uuid) -> Result<(), Report> {
    sqlx::query!(
        "UPDATE calendar_icloud_work SET sync_token=NULL,listed=false,next_token=NULL,pending_urls='{}',full_scan=true,scan_urls='{}' WHERE id=$1",
        id
    )
    .execute(&mut **tx)
    .await
    .map_err(report)?;
    Ok(())
}

impl IcloudCalendarRepository for PgCalendarRepository {
    async fn claim_icloud_calendar(
        &self,
        lease_id: Uuid,
        range: OccurrenceRange,
    ) -> Result<Option<IcloudCalendarLease>, Report> {
        let mut tx = self.pool.begin().await.map_err(report)?;
        let mut log = ChangeLogBatch::default();
        // A link that stopped syncing takes its calendars with it.
        let inactive = sqlx::query_scalar!(
            r#"SELECT a.email_link_id FROM calendar_accounts a JOIN email_links l ON l.id=a.email_link_id
            WHERE a.provider='icloud' AND a.sync_status<>'disabled' AND NOT l.is_sync_active
            FOR UPDATE OF l SKIP LOCKED"#
        )
        .fetch_all(&mut *tx)
        .await
        .map_err(report)?;
        for link_id in inactive {
            disable_calendar_capability_tx(&mut tx, &mut log, link_id).await?;
        }
        // Every active iCloud Mail link gets a calendar account once. A
        // disabled one (the owner disconnected the calendar) stays disabled.
        let new_links = sqlx::query!(
            r#"SELECT l.id,l.macro_id,l.email_address::text AS "email_address!" FROM email_links l
            WHERE l.provider='ICLOUD' AND l.is_sync_active
              AND NOT EXISTS(SELECT 1 FROM calendar_accounts a WHERE a.email_link_id=l.id)
            LIMIT $1"#,
            NEW_ACCOUNTS_PER_CLAIM
        )
        .fetch_all(&mut *tx)
        .await
        .map_err(report)?;
        for link in new_links {
            sqlx::query!(
                r#"INSERT INTO calendar_accounts(id,owner_id,email_link_id,provider,provider_account_id)
                VALUES($1,$2,$3,'icloud',$4) ON CONFLICT(email_link_id) DO NOTHING"#,
                Uuid::now_v7(),
                link.macro_id,
                link.id,
                link.email_address
            )
            .execute(&mut *tx)
            .await
            .map_err(report)?;
        }
        let missing_discovery = sqlx::query!(
            r#"SELECT a.id,l.sync_generation,l.grant_generation FROM calendar_accounts a JOIN email_links l ON l.id=a.email_link_id
            WHERE a.provider='icloud' AND a.sync_status<>'disabled' AND l.is_sync_active
              AND NOT EXISTS(SELECT 1 FROM calendar_icloud_work x WHERE x.account_id=a.id AND x.calendar_id IS NULL)"#
        )
        .fetch_all(&mut *tx)
        .await
        .map_err(report)?;
        for account in missing_discovery {
            sqlx::query!(
                r#"INSERT INTO calendar_icloud_work(id,account_id,sync_generation,grant_generation,starts_at,ends_at)
                VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(account_id) WHERE calendar_id IS NULL DO NOTHING"#,
                Uuid::now_v7(),
                account.id,
                account.sync_generation,
                account.grant_generation,
                range.starts_at,
                range.ends_at
            )
            .execute(&mut *tx)
            .await
            .map_err(report)?;
        }
        // A new password (a reconnect) is the only way out of
        // reauthorization: the work still carries the old generations.
        sqlx::query!(
            r#"UPDATE calendar_accounts a SET sync_status='pending',last_sync_error=NULL
            FROM email_links l WHERE l.id=a.email_link_id AND a.provider='icloud' AND a.sync_status='reauth_required'
              AND l.is_sync_active AND EXISTS(SELECT 1 FROM calendar_icloud_work w WHERE w.account_id=a.id
                AND(w.sync_generation<>l.sync_generation OR w.grant_generation<>l.grant_generation))"#
        )
        .execute(&mut *tx)
        .await
        .map_err(report)?;
        // New generations void every lease and token, and a window that
        // slid forward needs every series expanded again.
        sqlx::query!(
            r#"UPDATE calendar_icloud_work w SET sync_generation=l.sync_generation,grant_generation=l.grant_generation,
                sync_token=NULL,listed=false,next_token=NULL,pending_urls='{}',full_scan=true,scan_urls='{}',
                starts_at=$1,ends_at=$2,lease_id=NULL,lease_until=NULL,next_run_at=now(),attempts=0,auth_refusals=0
            FROM calendar_accounts a JOIN email_links l ON l.id=a.email_link_id
            WHERE a.id=w.account_id AND a.provider='icloud' AND a.sync_status<>'disabled' AND l.is_sync_active
              AND(w.sync_generation<>l.sync_generation OR w.grant_generation<>l.grant_generation OR w.ends_at<$2)"#,
            range.starts_at,
            range.ends_at
        )
        .execute(&mut *tx)
        .await
        .map_err(report)?;
        // A lease that ran out holds nothing: its worker's fence fails.
        sqlx::query!(
            "UPDATE calendar_icloud_work SET lease_id=NULL,lease_until=NULL WHERE lease_id IS NOT NULL AND lease_until<now()"
        )
        .execute(&mut *tx)
        .await
        .map_err(report)?;
        // One leased row per account, so an account's calendars are read
        // one after another, never in parallel against Apple. The unique
        // index calendar_icloud_work_one_lease turns a race between two
        // workers on one account into a violation for the later one, which
        // then claims nothing this time.
        sqlx::query!("SAVEPOINT icloud_lease")
            .execute(&mut *tx)
            .await
            .map_err(report)?;
        let row = sqlx::query!(
            r#"WITH candidate AS(SELECT w.id FROM calendar_icloud_work w JOIN calendar_accounts a ON a.id=w.account_id
                JOIN email_links l ON l.id=a.email_link_id LEFT JOIN calendars c ON c.id=w.calendar_id
                WHERE w.next_run_at<=now() AND(w.lease_until IS NULL OR w.lease_until<now())
                  AND(w.calendar_id IS NULL OR NOT c.is_deleted)
                  AND a.provider='icloud' AND a.sync_status NOT IN ('disabled','reauth_required')
                  AND l.provider='ICLOUD' AND l.is_sync_active
                  AND w.sync_generation=l.sync_generation AND w.grant_generation=l.grant_generation
                  AND NOT EXISTS(SELECT 1 FROM calendar_icloud_work y WHERE y.account_id=a.id AND y.lease_until>=now())
                ORDER BY w.next_run_at,w.calendar_id NULLS FIRST LIMIT 1 FOR UPDATE OF w SKIP LOCKED)
            UPDATE calendar_icloud_work w SET lease_id=$1,lease_until=now()+interval '3 minutes'
            FROM candidate,calendar_accounts a WHERE w.id=candidate.id AND a.id=w.account_id
            RETURNING w.id,w.account_id,w.calendar_id,w.sync_generation,w.grant_generation,w.sync_token,w.listed,w.pending_urls,
                w.starts_at,w.ends_at,w.attempts,a.owner_id,a.email_link_id"#,
            lease_id
        )
        .fetch_optional(&mut *tx)
        .await;
        let row = match row {
            Err(sqlx::Error::Database(error)) if error.is_unique_violation() => {
                sqlx::query!("ROLLBACK TO SAVEPOINT icloud_lease")
                    .execute(&mut *tx)
                    .await
                    .map_err(report)?;
                log.commit(tx).await?;
                return Ok(None);
            }
            other => other.map_err(report)?,
        };
        let Some(row) = row else {
            log.commit(tx).await?;
            return Ok(None);
        };
        let binding = CalendarGrantBinding {
            link_id: row.email_link_id,
            sync_generation: row.sync_generation,
            grant_generation: row.grant_generation,
        };
        let (target, calendar_zone) = match row.calendar_id {
            None => (None, None),
            Some(id) => {
                let c = sqlx::query!(
                    "SELECT provider_calendar_id,access_role,time_zone FROM calendars WHERE id=$1",
                    id
                )
                .fetch_one(&mut *tx)
                .await
                .map_err(report)?;
                (
                    Some(ProviderCalendarTarget {
                        binding: Some(binding),
                        provider: CalendarProvider::Icloud,
                        owner_id: row.owner_id.clone(),
                        email_link_id: row.email_link_id,
                        account_id: row.account_id,
                        calendar_id: id,
                        provider_calendar_id: c.provider_calendar_id,
                        is_read_only: true,
                        observed_access_role: c.access_role,
                        range: OccurrenceRange {
                            starts_at: row.starts_at,
                            ends_at: row.ends_at,
                            start_date: row.starts_at.date_naive(),
                            end_date: row.ends_at.date_naive(),
                        },
                    }),
                    c.time_zone,
                )
            }
        };
        sqlx::query!(
            "UPDATE calendar_accounts SET sync_status='syncing' WHERE id=$1 AND sync_status='pending'",
            row.account_id
        )
        .execute(&mut *tx)
        .await
        .map_err(report)?;
        log.commit(tx).await?;
        Ok(Some(IcloudCalendarLease {
            id: row.id,
            lease_id,
            binding,
            account_id: row.account_id,
            owner_id: row.owner_id,
            target,
            calendar_zone,
            sync_token: row.sync_token,
            listed: row.listed,
            pending: row.pending_urls,
            attempts: row.attempts,
        }))
    }

    async fn renew_icloud_calendar(&self, lease: &IcloudCalendarLease) -> Result<(), Report> {
        let mut tx = self.pool.begin().await.map_err(report)?;
        fence(&mut tx, lease).await?;
        sqlx::query!(
            "UPDATE calendar_icloud_work SET lease_until=now()+interval '3 minutes' WHERE id=$1",
            lease.id
        )
        .execute(&mut *tx)
        .await
        .map_err(report)?;
        tx.commit().await.map_err(report)
    }

    async fn commit_icloud_calendars(
        &self,
        lease: &IcloudCalendarLease,
        discovery: IcloudDiscovery,
    ) -> Result<bool, Report> {
        let IcloudDiscovery {
            calendars,
            undescribed,
        } = discovery;
        if lease.target.is_some() {
            return Err(rootcause::report!(
                "calendar discovery requires an account lease"
            ));
        }
        let mut tx = self.pool.begin().await.map_err(report)?;
        let mut log = ChangeLogBatch::default();
        fence(&mut tx, lease).await?;
        let range = OccurrenceRange::maintenance_horizon(Utc::now());
        // Apple's lowest order is the calendar it lists first.
        let primary = calendars
            .iter()
            .min_by_key(|c| (c.order.unwrap_or(i32::MAX), c.url.clone()))
            .map(|c| c.url.clone());
        let mut observed = vec![];
        let mut changed = false;
        for calendar in calendars {
            observed.push(calendar.url.clone());
            let is_primary = primary.as_ref() == Some(&calendar.url);
            // A new or renamed calendar is news to the owner's open views.
            let shown = sqlx::query!(
                "SELECT name,color,time_zone FROM calendars WHERE account_id=$1 AND provider_calendar_id=$2 AND NOT is_deleted",
                lease.account_id,
                calendar.url
            )
            .fetch_optional(&mut *tx)
            .await
            .map_err(report)?;
            changed |= shown.is_none_or(|shown| {
                shown.name != calendar.name
                    || shown.color != calendar.color
                    || shown.time_zone != calendar.time_zone
            });
            let upserted = upsert_calendar_tx(
                &mut tx,
                &mut log,
                lease.binding.link_id,
                lease.account_id,
                ProviderCalendar {
                    provider_calendar_id: calendar.url,
                    name: calendar.name,
                    description: None,
                    time_zone: calendar.time_zone,
                    color: calendar.color,
                    // Quewd reads iCloud calendars only.
                    access_role: Some("reader".to_owned()),
                    is_primary,
                    is_selected: true,
                    default_reminders: vec![],
                },
                Some(CalendarProvider::Icloud),
            )
            .await?;
            changed |= upserted.team_ooo_changed;
            sqlx::query!(
                r#"INSERT INTO calendar_icloud_work(id,account_id,calendar_id,sync_generation,grant_generation,starts_at,ends_at)
                VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(account_id,calendar_id) WHERE calendar_id IS NOT NULL DO NOTHING"#,
                Uuid::now_v7(),
                lease.account_id,
                upserted.row.id,
                lease.binding.sync_generation,
                lease.binding.grant_generation,
                range.starts_at,
                range.ends_at
            )
            .execute(&mut *tx)
            .await
            .map_err(report)?;
        }
        // A calendar iCloud stopped listing goes with its events; listed
        // again later, it is imported from scratch. One it listed without
        // describing stays as it was.
        observed.extend(undescribed);
        let removed = sqlx::query_scalar!(
            r#"UPDATE calendars SET is_deleted=true,synced_at=NULL,materialized_starts_at=NULL,materialized_ends_at=NULL,
                materialized_start_date=NULL,materialized_end_date=NULL
            WHERE account_id=$1 AND NOT(provider_calendar_id=ANY($2::text[])) AND NOT is_deleted RETURNING id"#,
            lease.account_id,
            &observed
        )
        .fetch_all(&mut *tx)
        .await
        .map_err(report)?;
        changed |= !removed.is_empty();
        for calendar_id in removed {
            log.record(
                lease.binding.link_id,
                CalendarChangeOp::DeleteCalendar(calendar_id),
            );
            retire_sources(&mut tx, &mut log, calendar_id, &[], Some(&[])).await?;
            let work = sqlx::query_scalar!(
                "SELECT id FROM calendar_icloud_work WHERE account_id=$1 AND calendar_id=$2",
                lease.account_id,
                calendar_id
            )
            .fetch_optional(&mut *tx)
            .await
            .map_err(report)?;
            if let Some(work) = work {
                reset_scan(&mut tx, work).await?;
            }
        }
        sqlx::query!(
            "UPDATE calendar_icloud_work SET lease_id=NULL,lease_until=NULL,next_run_at=now()+make_interval(secs=>$2),attempts=0,last_error=NULL WHERE id=$1",
            lease.id,
            ICLOUD_DISCOVERY_INTERVAL.as_seconds_f64()
        )
        .execute(&mut *tx)
        .await
        .map_err(report)?;
        refusals_cleared(&mut tx, lease.account_id).await?;
        log.commit(tx).await?;
        Ok(changed)
    }

    async fn checkpoint_icloud_calendar(
        &self,
        lease: &IcloudCalendarLease,
        progress: IcloudProgress,
    ) -> Result<(), Report> {
        let target = lease
            .target
            .as_ref()
            .ok_or_else(|| rootcause::report!("calendar checkpoint requires a calendar"))?;
        let mut tx = self.pool.begin().await.map_err(report)?;
        let mut log = ChangeLogBatch::default();
        fence(&mut tx, lease).await?;
        // Every checkpoint follows an answer iCloud gave under the password.
        refusals_cleared(&mut tx, lease.account_id).await?;
        let state = sqlx::query!(
            "SELECT listed,full_scan,next_token,pending_urls FROM calendar_icloud_work WHERE id=$1",
            lease.id
        )
        .fetch_one(&mut *tx)
        .await
        .map_err(report)?;
        match progress {
            IcloudProgress::Reset => {
                reset_scan(&mut tx, lease.id).await?;
                sqlx::query!(
                    "UPDATE calendar_icloud_work SET lease_id=NULL,lease_until=NULL,next_run_at=now() WHERE id=$1",
                    lease.id
                )
                .execute(&mut *tx)
                .await
                .map_err(report)?;
            }
            IcloudProgress::Yield => {
                if !state.listed {
                    return Err(rootcause::report!("iCloud calendar round was not listed"));
                }
                sqlx::query!(
                    "UPDATE calendar_icloud_work SET lease_id=NULL,lease_until=NULL,next_run_at=now() WHERE id=$1",
                    lease.id
                )
                .execute(&mut *tx)
                .await
                .map_err(report)?;
            }
            IcloudProgress::Listed(changes) => {
                if state.listed {
                    return Err(rootcause::report!("iCloud calendar round was listed already"));
                }
                retire_sources(&mut tx, &mut log, target.calendar_id, &changes.removed, None)
                    .await?;
                let pending: Vec<String> = changes
                    .changed
                    .into_iter()
                    .collect::<std::collections::BTreeSet<_>>()
                    .into_iter()
                    .collect();
                let scan: &[String] = if state.full_scan { &pending } else { &[] };
                sqlx::query!(
                    "UPDATE calendar_icloud_work SET listed=true,next_token=$2,pending_urls=$3,scan_urls=$4 WHERE id=$1",
                    lease.id,
                    changes.token,
                    &pending,
                    scan
                )
                .execute(&mut *tx)
                .await
                .map_err(report)?;
            }
            IcloudProgress::Imported { done, retired } => {
                if !state.listed {
                    return Err(rootcause::report!("iCloud calendar round was not listed"));
                }
                if done.iter().any(|url| !state.pending_urls.contains(url)) {
                    return Err(rootcause::report!(
                        "iCloud calendar import acknowledged an unlisted resource"
                    ));
                }
                retire_sources(&mut tx, &mut log, target.calendar_id, &retired, None).await?;
                sqlx::query!(
                    "UPDATE calendar_icloud_work SET pending_urls=ARRAY(SELECT u FROM unnest(pending_urls) u WHERE NOT(u=ANY($2::text[]))),attempts=0,last_error=NULL WHERE id=$1",
                    lease.id,
                    &done
                )
                .execute(&mut *tx)
                .await
                .map_err(report)?;
            }
            IcloudProgress::Finish => {
                if !state.listed || !state.pending_urls.is_empty() {
                    return Err(rootcause::report!(
                        "iCloud calendar round still has unimported resources"
                    ));
                }
                if state.full_scan {
                    let scan = sqlx::query_scalar!(
                        "SELECT scan_urls FROM calendar_icloud_work WHERE id=$1",
                        lease.id
                    )
                    .fetch_one(&mut *tx)
                    .await
                    .map_err(report)?;
                    retire_sources(&mut tx, &mut log, target.calendar_id, &[], Some(&scan))
                        .await?;
                }
                sqlx::query!(
                    r#"UPDATE calendar_icloud_work SET sync_token=next_token,next_token=NULL,listed=false,full_scan=false,scan_urls='{}',
                        lease_id=NULL,lease_until=NULL,next_run_at=now()+make_interval(secs=>$2),attempts=0,last_error=NULL WHERE id=$1"#,
                    lease.id,
                    ICLOUD_ROUND_INTERVAL.as_seconds_f64()
                )
                .execute(&mut *tx)
                .await
                .map_err(report)?;
                if visible_calendar_sync_error_tx(&mut tx, target.calendar_id)
                    .await?
                    .is_some()
                {
                    log.record(
                        lease.binding.link_id,
                        CalendarChangeOp::UpsertCalendar(target.calendar_id),
                    );
                }
                sqlx::query!(
                    r#"UPDATE calendars SET synced_at=now(),last_sync_error=NULL,last_sync_error_at=NULL,last_sync_error_kind=NULL,consecutive_sync_failures=0,
                        materialized_starts_at=$2,materialized_ends_at=$3,materialized_start_date=$4,materialized_end_date=$5 WHERE id=$1"#,
                    target.calendar_id,
                    target.range.starts_at,
                    target.range.ends_at,
                    target.range.start_date,
                    target.range.end_date
                )
                .execute(&mut *tx)
                .await
                .map_err(report)?;
                sqlx::query!(
                    r#"UPDATE calendar_accounts a SET sync_status=CASE WHEN EXISTS(SELECT 1 FROM calendars c WHERE c.account_id=a.id AND NOT c.is_deleted AND c.synced_at IS NULL) THEN 'syncing' ELSE 'ready' END,
                        last_synced_at=now(),last_sync_error=NULL WHERE a.id=$1"#,
                    lease.account_id
                )
                .execute(&mut *tx)
                .await
                .map_err(report)?;
            }
        }
        log.commit(tx).await
    }

    async fn fail_icloud_calendar(
        &self,
        lease: &IcloudCalendarLease,
        kind: CalendarProviderErrorKind,
    ) -> Result<bool, Report> {
        let message = match kind {
            CalendarProviderErrorKind::ReauthRequired => "Reconnect iCloud with a new app-specific password",
            CalendarProviderErrorKind::Permanent => "iCloud could not synchronize this calendar",
            _ => "iCloud calendar synchronization will retry",
        };
        let mut tx = self.pool.begin().await.map_err(report)?;
        let mut log = ChangeLogBatch::default();
        // An old worker must not alter the replacement password's health.
        // If its lease only ran out and no one took the row since, it still
        // backs off rather than retrying at once.
        if fence(&mut tx, lease).await.is_err() {
            drop(tx);
            sqlx::query!(
                r#"UPDATE calendar_icloud_work SET lease_id=NULL,lease_until=NULL,attempts=attempts+1,
                    next_run_at=now()+make_interval(secs=>LEAST(900,30*power(2,LEAST(attempts,5)))::int)
                WHERE id=$1 AND lease_id=$2"#,
                lease.id,
                lease.lease_id
            )
            .execute(&self.pool)
            .await
            .map_err(report)?;
            return Ok(false);
        }
        sqlx::query!(
            r#"UPDATE calendar_icloud_work SET lease_id=NULL,lease_until=NULL,last_error=$2,attempts=attempts+1,
                next_run_at=now()+make_interval(secs=>LEAST(900,30*power(2,LEAST(attempts,5)))::int) WHERE id=$1"#,
            lease.id,
            message
        )
        .execute(&mut *tx)
        .await
        .map_err(report)?;
        let mut badge_changed = false;
        if let Some(target) = &lease.target {
            let shown_before = visible_calendar_sync_error_tx(&mut tx, target.calendar_id).await?;
            let failures = sqlx::query_scalar!(
                "UPDATE calendars SET last_sync_error=$2,last_sync_error_kind=$3,last_sync_error_at=now(),consecutive_sync_failures=consecutive_sync_failures+1 WHERE id=$1 RETURNING consecutive_sync_failures",
                target.calendar_id,
                message,
                super::sync_health::stored_sync_failure(kind.into())
            )
            .fetch_optional(&mut *tx)
            .await
            .map_err(report)?;
            badge_changed = failures.is_some_and(|failures| {
                failure_changes_sync_error_badge(shown_before.as_deref(), failures, message)
            });
            if badge_changed {
                log.record(
                    lease.binding.link_id,
                    CalendarChangeOp::UpsertCalendar(target.calendar_id),
                );
            }
        }
        // Apple answers a sound password with a stray 401 now and then: only
        // refusals in a row, with no other answer between, ask the owner to
        // reconnect, which stops syncing until they do. Other failures
        // neither count nor clear them.
        let reauth = if kind == CalendarProviderErrorKind::ReauthRequired {
            let refusals = sqlx::query_scalar!(
                "UPDATE calendar_icloud_work SET auth_refusals=auth_refusals+1 WHERE account_id=$1 AND calendar_id IS NULL RETURNING auth_refusals",
                lease.account_id
            )
            .fetch_optional(&mut *tx)
            .await
            .map_err(report)?;
            refusals.is_some_and(|refusals| refusals >= REAUTH_AFTER_REFUSALS)
        } else {
            false
        };
        // A fault on one calendar shows on that calendar, not the account;
        // only the account's own discovery speaks for the account.
        let account_fault = lease.target.is_none() && kind == CalendarProviderErrorKind::Permanent;
        if reauth || account_fault {
            sqlx::query!(
                "UPDATE calendar_accounts SET sync_status=$2,last_sync_error=$3 WHERE id=$1",
                lease.account_id,
                if reauth { "reauth_required" } else { "error" },
                message
            )
            .execute(&mut *tx)
            .await
            .map_err(report)?;
        }
        log.commit(tx).await?;
        Ok(badge_changed || reauth)
    }
}
