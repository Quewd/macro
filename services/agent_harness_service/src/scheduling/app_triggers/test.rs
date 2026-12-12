use std::sync::Mutex;

use connectors::app_webhooks::{PendingDelivery, PushedEvent, WebhookEndpoint};
use connectors::fake::FakeConnectors;
use quewd_user_id::cowlike::CowLike;
use quewd_uuid::Uuid;
use scheduled_action::domain::event_trigger::EventRejection;

use super::*;

#[derive(Default)]
struct Store {
    pending: Mutex<Vec<PendingDelivery>>,
    failed: Arc<Mutex<Vec<String>>>,
}

impl AppWebhookStore for Store {
    async fn registered(&self, _: &MacroUserIdStr<'static>, _: &str) -> Result<bool, Report> {
        Ok(false)
    }
    async fn reserve(&self, _: &WebhookEndpoint) -> Result<bool, Report> {
        Ok(true)
    }
    async fn complete(&self, _: &WebhookEndpoint, _: Option<&str>) -> Result<(), Report> {
        Ok(())
    }
    async fn endpoints(&self) -> Result<Vec<(WebhookEndpoint, Option<String>)>, Report> {
        Ok(Vec::new())
    }
    async fn remove(&self, _: Uuid) -> Result<(), Report> {
        Ok(())
    }
    async fn find(&self, _: Uuid) -> Result<Option<WebhookEndpoint>, Report> {
        Ok(None)
    }
    async fn receive(&self, _: Uuid, _: &PushedEvent) -> Result<bool, Report> {
        Ok(true)
    }
    async fn pending(&self, _: i64) -> Result<Vec<PendingDelivery>, Report> {
        Ok(self.pending.lock().unwrap().clone())
    }
    async fn admitted(&self, endpoint_id: Uuid, delivery_id: &str) -> Result<(), Report> {
        self.pending.lock().unwrap().retain(|delivery| {
            delivery.endpoint_id != endpoint_id || delivery.event.delivery_id != delivery_id
        });
        Ok(())
    }
    async fn failed(&self, _: Uuid, delivery_id: &str) -> Result<(), Report> {
        self.failed.lock().unwrap().push(delivery_id.to_owned());
        Ok(())
    }
    async fn purge(&self) -> Result<u64, Report> {
        Ok(0)
    }
}

/// Fails once per event, then admits; rejects `bad` kinds.
#[derive(Default)]
struct Ingestion {
    seen: Mutex<Vec<IncomingEvent>>,
}

impl EventIngestion for Ingestion {
    async fn ingest(&self, event: &IncomingEvent) -> Result<EventIngestionResult, Report> {
        let mut seen = self.seen.lock().unwrap();
        let first = !seen.iter().any(|earlier| earlier.event_id == event.event_id);
        seen.push(event.clone());
        let EventPayload::App(app) = &event.payload else {
            panic!("not an app event");
        };
        if app.kind == "bad" {
            return Ok(EventIngestionResult::Rejected(EventRejection::InvalidIdentity));
        }
        if first {
            return Err(rootcause::report!("database down"));
        }
        Ok(EventIngestionResult::Admitted { inserted: 1 })
    }
}

fn delivery(id: &str, kind: &str) -> PendingDelivery {
    PendingDelivery {
        endpoint_id: Uuid::from_u128(1),
        event_id: quewd_uuid::generate_uuid_v7(),
        owner: MacroUserIdStr::parse_from_str("macro|push@example.com")
            .unwrap()
            .into_owned(),
        app: "stripe".to_owned(),
        event: PushedEvent {
            delivery_id: id.to_owned(),
            kind: kind.to_owned(),
            item_id: "ch_1".to_owned(),
            title: None,
            updated_at: None,
            payload: None,
        },
    }
}

#[tokio::test]
async fn deliveries_are_admitted_once_under_the_id_they_arrived_with() {
    let store = Store::default();
    let good = delivery("evt_1", "charge.succeeded");
    let bad = delivery("evt_2", "bad");
    store.pending.lock().unwrap().extend([good.clone(), bad]);
    let failed = Arc::clone(&store.failed);
    let webhooks = AppWebhooks::new(store, Arc::new(FakeConnectors::new().build()), "https://api");
    let ingestion = Ingestion::default();

    // Admission is down for the good one: it stays, backing off. The
    // rejected one is done.
    assert_eq!(admit_deliveries(&webhooks, &ingestion).await.unwrap(), 0);
    let left = webhooks.pending(10).await.unwrap();
    assert_eq!(left, vec![good.clone()]);
    assert_eq!(*failed.lock().unwrap(), vec!["evt_1".to_owned()]);

    // The next pass admits it, under the same event id.
    assert_eq!(admit_deliveries(&webhooks, &ingestion).await.unwrap(), 1);
    assert!(webhooks.pending(10).await.unwrap().is_empty());
    let seen = ingestion.seen.lock().unwrap();
    let tries: Vec<_> = seen
        .iter()
        .filter(|event| event.event_id == good.event_id)
        .collect();
    assert_eq!(tries.len(), 2);
    assert!(tries.iter().all(|event| event.normalize().is_ok()));
}

/// Stripe's webhook asks for exactly the events Stripe routines may watch.
#[test]
fn stripe_routines_watch_the_events_its_webhook_asks_for() {
    assert_eq!(
        connectors::app_webhooks::STRIPE_EVENTS,
        scheduled_action::domain::event_trigger::STRIPE_KINDS
    );
}
