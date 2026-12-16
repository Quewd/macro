use super::*;
use chrono::TimeZone;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

const HEALTHY: Uuid = Uuid::from_u128(1);
const BROKEN: Uuid = Uuid::from_u128(2);

#[derive(Debug, thiserror::Error)]
#[error("queue unavailable")]
struct QueueError;

#[derive(Default)]
struct Data {
    due: Vec<DueGmailInbox>,
    calls: Vec<String>,
    watch_refusals: HashMap<Uuid, EmailApiError>,
    cursors: HashMap<Uuid, Result<SyncCursor, EmailApiError>>,
    queue_fails_for: Option<Uuid>,
}

#[derive(Clone, Default)]
struct Fake(Arc<Mutex<Data>>);

impl Fake {
    fn record(&self, call: String) {
        self.0.lock().unwrap().calls.push(call);
    }
}

fn expiry() -> DateTime<Utc> {
    Utc.timestamp_opt(1_900_000_000, 0).unwrap()
}

impl GmailWatchRepository for Fake {
    async fn claim_due(&self, _: u8, _: WatchSchedule) -> Result<Vec<DueGmailInbox>, MailboxError> {
        Ok(std::mem::take(&mut self.0.lock().unwrap().due))
    }
    async fn registered(
        &self,
        link: Uuid,
        expires_at: DateTime<Utc>,
        _: WatchSchedule,
    ) -> Result<(), MailboxError> {
        assert_eq!(expires_at, expiry());
        self.record(format!("registered {}", link.as_u128()));
        Ok(())
    }
    async fn refused(&self, link: Uuid, reason: &str) -> Result<(), MailboxError> {
        self.record(format!("refused {} {reason}", link.as_u128()));
        Ok(())
    }
}

impl GmailWatchGateway for Fake {
    async fn register(&self, link: Uuid) -> Result<DateTime<Utc>, EmailApiError> {
        self.record(format!("register {}", link.as_u128()));
        self.0
            .lock()
            .unwrap()
            .watch_refusals
            .get(&link)
            .cloned()
            .map_or(Ok(expiry()), Err)
    }
    async fn current_cursor(&self, link: Uuid) -> Result<SyncCursor, EmailApiError> {
        self.0
            .lock()
            .unwrap()
            .cursors
            .get(&link)
            .cloned()
            .unwrap_or_else(|| Ok(SyncCursor::gmail("500")))
    }
}

impl GmailPushQueue for Fake {
    type Err = QueueError;
    async fn notify(&self, link: Uuid, history_id: u64) -> Result<(), QueueError> {
        if self.0.lock().unwrap().queue_fails_for == Some(link) {
            return Err(QueueError);
        }
        self.record(format!("queued {} {history_id}", link.as_u128()));
        Ok(())
    }
}

fn due(link_id: Uuid, register: bool) -> DueGmailInbox {
    DueGmailInbox { link_id, register }
}

async fn run(data: Data) -> (bool, Vec<String>) {
    let fake = Fake(Arc::new(Mutex::new(data)));
    let service = GmailWatchService::new(fake.clone(), fake.clone(), fake.clone());
    let worked = service.execute_once().await.unwrap();
    let calls = fake.0.lock().unwrap().calls.clone();
    (worked, calls)
}

#[tokio::test]
async fn an_inbox_whose_watch_is_refused_is_recorded_and_still_read() {
    let (worked, calls) = run(Data {
        due: vec![due(HEALTHY, true)],
        watch_refusals: HashMap::from([(HEALTHY, EmailApiError::Forbidden)]),
        ..Data::default()
    })
    .await;
    assert!(worked);
    assert_eq!(
        calls,
        [
            "register 1".to_owned(),
            format!("refused 1 {}", EmailApiError::Forbidden),
            "queued 1 500".to_owned(),
        ]
    );
}

#[tokio::test]
async fn an_accepted_watch_is_recorded_with_its_expiry() {
    let (_, calls) = run(Data {
        due: vec![due(HEALTHY, true)],
        ..Data::default()
    })
    .await;
    assert_eq!(calls, ["register 1", "registered 1", "queued 1 500"]);
}

#[tokio::test]
async fn a_poll_between_registrations_leaves_the_watch_alone() {
    let (_, calls) = run(Data {
        due: vec![due(HEALTHY, false)],
        ..Data::default()
    })
    .await;
    assert_eq!(calls, ["queued 1 500"]);
}

#[tokio::test]
async fn one_failing_inbox_never_holds_up_the_next() {
    for broken in [
        Data {
            cursors: HashMap::from([(BROKEN, Err(EmailApiError::AuthRequired))]),
            ..Data::default()
        },
        Data {
            cursors: HashMap::from([(BROKEN, Ok(SyncCursor::gmail("not a number")))]),
            ..Data::default()
        },
        Data {
            queue_fails_for: Some(BROKEN),
            ..Data::default()
        },
    ] {
        let (_, calls) = run(Data {
            due: vec![due(BROKEN, false), due(HEALTHY, false)],
            ..broken
        })
        .await;
        assert_eq!(calls, ["queued 1 500"]);
    }
}

#[tokio::test]
async fn nothing_due_is_idle() {
    assert_eq!(run(Data::default()).await, (false, Vec::new()));
}
