use std::sync::Mutex;

use serde_json::json;

use super::*;

const OWNER: &str = "macro|owner@example.com";

#[derive(Default)]
struct Store {
    seen: Mutex<HashMap<(String, String), SeenItems>>,
    event_ids: Mutex<HashMap<String, Uuid>>,
    /// Fail the next this many records.
    fail_records: Mutex<usize>,
}

impl AppPollStore for Store {
    async fn watched(&self) -> Result<Vec<(MacroUserIdStr<'static>, String)>, Report> {
        Ok(vec![
            (
                MacroUserIdStr::parse_from_str(OWNER).unwrap(),
                "linear".to_owned(),
            ),
            (
                MacroUserIdStr::parse_from_str(OWNER).unwrap(),
                "broken".to_owned(),
            ),
        ])
    }

    async fn claim(&self, _: &MacroUserIdStr<'static>, _: &str) -> Result<bool, Report> {
        Ok(true)
    }

    async fn seen(
        &self,
        owner: &MacroUserIdStr<'static>,
        app: &str,
    ) -> Result<Option<SeenItems>, Report> {
        Ok(self
            .seen
            .lock()
            .unwrap()
            .get(&(owner.as_ref().to_owned(), app.to_owned()))
            .cloned())
    }

    async fn event_id(
        &self,
        owner: &MacroUserIdStr<'static>,
        app: &str,
        item_id: &str,
        kind: &str,
        version: &str,
    ) -> Result<Uuid, Report> {
        Ok(*self
            .event_ids
            .lock()
            .unwrap()
            .entry(Self::key(owner, app, item_id, kind, version))
            .or_insert_with(quewd_uuid::generate_uuid_v7))
    }

    async fn purge(&self) -> Result<u64, Report> {
        Ok(0)
    }

    async fn record(
        &self,
        owner: &MacroUserIdStr<'static>,
        app: &str,
        items: &[PolledItem],
    ) -> Result<(), Report> {
        {
            let mut fail = self.fail_records.lock().unwrap();
            if *fail > 0 {
                *fail -= 1;
                return Err(rootcause::report!("database down"));
            }
        }
        let mut seen = self.seen.lock().unwrap();
        let entry = seen
            .entry((owner.as_ref().to_owned(), app.to_owned()))
            .or_default();
        for item in items {
            entry.insert(item.id.clone(), item.updated_at.clone());
        }
        Ok(())
    }
}

impl Store {
    fn key(owner: &MacroUserIdStr<'static>, app: &str, item_id: &str, kind: &str, version: &str) -> String {
        format!("{}|{app}|{item_id}|{kind}|{version}", owner.as_ref())
    }
}

struct Lister(Mutex<Value>);

impl AppLister for Lister {
    async fn list(
        &self,
        _owner: &MacroUserIdStr<'static>,
        app: &str,
    ) -> Result<Option<Value>, Report> {
        if app == "broken" {
            return Err(rootcause::report!("the server is down"));
        }
        Ok(Some(self.0.lock().unwrap().clone()))
    }
}

/// Admits every event; `fail_after` makes the ingest after that many fail,
/// once.
#[derive(Default)]
struct Admitted(Mutex<Vec<IncomingEvent>>, Mutex<Option<usize>>);

impl EventIngestion for Admitted {
    async fn ingest(&self, event: &IncomingEvent) -> Result<EventIngestionResult, Report> {
        let mut events = self.0.lock().unwrap();
        let mut fail_after = self.1.lock().unwrap();
        if *fail_after == Some(events.len()) {
            *fail_after = None;
            return Err(rootcause::report!("admission down"));
        }
        events.push(event.clone());
        Ok(EventIngestionResult::Admitted { inserted: 1 })
    }
}

#[test]
fn listings_give_their_items_wherever_they_nest() {
    let linear = json!({ "issues": { "nodes": [
        { "id": "a", "title": "Bug", "updatedAt": "2026-12-11T10:00:00Z" },
        { "id": "b", "identifier": "ENG-2" },
    ] } });
    let items = polled_items(&linear);
    assert_eq!(items.len(), 2);
    assert_eq!(items[0].id, "a");
    assert_eq!(items[0].title.as_deref(), Some("Bug"));
    assert_eq!(items[0].updated_at.as_deref(), Some("2026-12-11T10:00:00Z"));
    assert_eq!(items[1].title.as_deref(), Some("ENG-2"));

    // Calendly names events by uri.
    let calendly = json!({ "collection": [{ "uri": "https://api.calendly.com/scheduled_events/x", "name": "Intro", "updated_at": "t1" }] });
    assert_eq!(
        polled_items(&calendly)[0].id,
        "https://api.calendly.com/scheduled_events/x"
    );
    // Nothing that looks like items.
    assert!(polled_items(&json!({ "message": "ok", "count": 3 })).is_empty());
}

#[test]
fn new_ids_are_created_and_moved_times_are_updated() {
    let seen: SeenItems = [
        ("a".to_owned(), Some("t1".to_owned())),
        ("b".to_owned(), Some("t1".to_owned())),
        ("c".to_owned(), None),
    ]
    .into();
    let items = polled_items(&json!([
        { "id": "a", "updatedAt": "t1" },
        { "id": "b", "updatedAt": "t2" },
        { "id": "c" },
        { "id": "d", "updatedAt": "t1" },
    ]));
    let found: Vec<(&str, &str)> = changes(&seen, &items)
        .into_iter()
        .map(|(kind, item)| (kind, item.id.as_str()))
        .collect();
    assert_eq!(found, vec![("updated", "b"), ("created", "d")]);
}

#[tokio::test]
async fn the_first_look_remembers_and_later_looks_admit_changes_once() {
    let poller = AppPoller::new(
        Store::default(),
        Lister(Mutex::new(json!([{ "id": "a", "updatedAt": "t1" }]))),
        Admitted::default(),
    );

    // The first look: nothing fires for what was already there. The broken
    // app fails on its own.
    let round = poller.round().await.unwrap();
    assert_eq!(
        round,
        PollRound {
            watched: 2,
            admitted: 0,
            failed: 1
        }
    );

    *poller.lister.0.lock().unwrap() = json!([
        { "id": "a", "updatedAt": "t2", "title": "Bug" },
        { "id": "b", "updatedAt": "t1" },
    ]);
    assert_eq!(poller.round().await.unwrap().admitted, 2);
    // Nothing changed since: nothing more fires.
    assert_eq!(poller.round().await.unwrap().admitted, 0);

    let events = poller.ingestion.0.lock().unwrap();
    let received: Vec<(String, String, Option<String>)> = events
        .iter()
        .map(|event| match &event.payload {
            EventPayload::App(app) => {
                assert_eq!(app.owner.as_ref(), OWNER);
                assert_eq!(app.app, "linear");
                (app.kind.clone(), app.item_id.clone(), app.title.clone())
            }
            other => panic!("not an app event: {other:?}"),
        })
        .collect();
    assert_eq!(
        received,
        vec![
            ("updated".to_owned(), "a".to_owned(), Some("Bug".to_owned())),
            ("created".to_owned(), "b".to_owned(), None),
        ]
    );
    // Each admits as an event routines can take.
    assert!(events.iter().all(|event| event.normalize().is_ok()));
}


#[test]
fn an_id_listed_twice_is_one_item() {
    let items = polled_items(&json!([
        { "id": "a", "updatedAt": "t1" },
        { "id": "a", "updatedAt": "t2" },
        { "id": "b" },
    ]));
    let ids: Vec<(&str, Option<&str>)> = items
        .iter()
        .map(|item| (item.id.as_str(), item.updated_at.as_deref()))
        .collect();
    assert_eq!(ids, vec![("a", Some("t1")), ("b", None)]);
}

/// A look that fails after admitting some changes (admission down for the
/// second, or the look not recorded) admits them again next round under the
/// same event ids, so routine admission, which takes an id once per
/// routine, runs nothing twice.
#[tokio::test]
async fn a_change_admitted_again_after_a_failed_look_keeps_its_event_id() {
    let poller = AppPoller::new(
        Store::default(),
        Lister(Mutex::new(json!([]))),
        Admitted::default(),
    );
    poller.round().await.unwrap();
    *poller.lister.0.lock().unwrap() = json!([
        { "id": "a", "updatedAt": "t1" },
        { "id": "b", "updatedAt": "t1" },
    ]);

    // Admission fails on the second change; then recording the look fails.
    *poller.ingestion.1.lock().unwrap() = Some(1);
    assert_eq!(poller.round().await.unwrap().failed, 2);
    *poller.store.fail_records.lock().unwrap() = 1;
    assert_eq!(poller.round().await.unwrap().failed, 2);
    poller.round().await.unwrap();
    assert_eq!(poller.round().await.unwrap().admitted, 0);

    let events = poller.ingestion.0.lock().unwrap();
    let mut ids: HashMap<String, std::collections::HashSet<Uuid>> = HashMap::new();
    for event in events.iter() {
        let EventPayload::App(app) = &event.payload else {
            panic!("not an app event");
        };
        ids.entry(app.item_id.clone()).or_default().insert(event.event_id);
    }
    assert_eq!(ids.len(), 2);
    assert!(
        ids.values().all(|ids| ids.len() == 1),
        "a change was admitted under more than one event id: {ids:?}"
    );
}
