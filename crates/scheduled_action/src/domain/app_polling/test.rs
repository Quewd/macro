use std::sync::Mutex;

use serde_json::json;

use super::*;

const OWNER: &str = "macro|owner@example.com";

#[derive(Default)]
struct Store {
    seen: Mutex<HashMap<(String, String), SeenItems>>,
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

    async fn record(
        &self,
        owner: &MacroUserIdStr<'static>,
        app: &str,
        items: &[PolledItem],
    ) -> Result<(), Report> {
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

#[derive(Default)]
struct Admitted(Mutex<Vec<IncomingEvent>>);

impl EventIngestion for Admitted {
    async fn ingest(&self, event: &IncomingEvent) -> Result<EventIngestionResult, Report> {
        self.0.lock().unwrap().push(event.clone());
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

