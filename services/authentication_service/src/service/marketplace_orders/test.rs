//! Checkout and orders end to end over fakes of PayPal and the store.

use std::collections::HashMap;
use std::sync::Mutex;

use chrono::TimeZone;

use super::*;
use crate::domain::marketplace_orders::{CaptureFacts, WordPricing};

const BUYER: &str = "macro|buyer@example.com";
const SELLER: &str = "macro|seller@example.com";
const STRANGER: &str = "macro|stranger@example.com";
const ORIGIN: &str = "https://app.example.com";

#[derive(Debug, thiserror::Error)]
#[error("fake failure")]
struct FakeError;

/// PayPal: orders by id; `approved` ones capture for `capture_cents`.
#[derive(Default)]
struct FakeApi {
    orders: Mutex<HashMap<String, PayPalOrderFacts>>,
    created: Mutex<Vec<NewPayPalOrder>>,
    captures: Mutex<Vec<(String, String)>>,
    /// What a capture takes (defaults to the order's amount).
    capture_cents: Mutex<Option<i64>>,
    /// The status a capture gets (defaults to COMPLETED).
    capture_status: Mutex<Option<&'static str>>,
    /// PayPal refuses to create orders.
    create_fails: bool,
    signature_valid: bool,
}

impl FakeApi {
    fn approve(&self, id: &str) {
        if let Some(order) = self.orders.lock().unwrap().get_mut(id) {
            order.status = PayPalOrderStatus::Approved;
        }
    }
}

impl PayPalOrdersApi for std::sync::Arc<FakeApi> {
    type Error = FakeError;

    async fn create_order(&self, request: &NewPayPalOrder) -> Result<CreatedPayPalOrder, FakeError> {
        if self.create_fails {
            return Err(FakeError);
        }
        let id = format!("PP{}", self.created.lock().unwrap().len() + 1);
        self.created.lock().unwrap().push(request.clone());
        self.orders.lock().unwrap().insert(
            id.clone(),
            PayPalOrderFacts {
                id: id.clone(),
                status: PayPalOrderStatus::Created,
                custom_id: Some(request.order_id.to_string()),
                amount_cents: request.amount_cents,
                currency: request.currency.clone(),
                captures: Vec::new(),
                approve_url: Some(format!("https://www.sandbox.paypal.com/checkoutnow?token={id}")),
            },
        );
        Ok(CreatedPayPalOrder {
            approve_url: format!("https://www.sandbox.paypal.com/checkoutnow?token={id}"),
            id,
        })
    }

    async fn order(&self, id: &str) -> Result<Option<PayPalOrderFacts>, FakeError> {
        Ok(self.orders.lock().unwrap().get(id).cloned())
    }

    async fn capture(&self, id: &str, request_id: &str) -> Result<PayPalOrderFacts, FakeError> {
        self.captures
            .lock()
            .unwrap()
            .push((id.to_owned(), request_id.to_owned()));
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(id).ok_or(FakeError)?;
        if order.status == PayPalOrderStatus::Approved {
            let status = self.capture_status.lock().unwrap().unwrap_or("COMPLETED");
            if status == "COMPLETED" {
                order.status = PayPalOrderStatus::Completed;
            }
            order.approve_url = None;
            order.captures.push(CaptureFacts {
                id: format!("CAP-{id}"),
                status: status.into(),
                amount_cents: self
                    .capture_cents
                    .lock()
                    .unwrap()
                    .unwrap_or(order.amount_cents),
                currency: order.currency.clone(),
            });
        }
        Ok(order.clone())
    }

    async fn verify_webhook(&self, _: &WebhookSignature, _: &str) -> Result<bool, FakeError> {
        Ok(self.signature_valid)
    }
}

#[derive(Default)]
struct FakeStore {
    orders: Mutex<HashMap<Uuid, Order>>,
    threads: Mutex<HashMap<Uuid, Thread>>,
    paid: Mutex<Vec<(Uuid, String)>>,
}

fn listing() -> Listing {
    Listing {
        store_slug: "reelroom".into(),
        listing_slug: "spokesperson".into(),
        title: "Spokesperson video".into(),
        seller_user_id: SELLER.into(),
        seller_name: "Seller".into(),
        currency: "USD".into(),
        packages: vec![Package {
            key: "tier-1".into(),
            title: "Basic".into(),
            price_cents: 15_000,
            delivery_days: 2,
            revision_count: 1,
            word_pricing: Some(WordPricing {
                included_words: 150,
                words_per_increment: 25,
                price_per_increment_cents: 2_500,
            }),
        }],
    }
}

impl OrderStore for std::sync::Arc<FakeStore> {
    type Error = FakeError;

    async fn listing(&self, store: &str, slug: &str) -> Result<Option<Listing>, FakeError> {
        Ok((store == "reelroom" && slug == "spokesperson").then(listing))
    }

    async fn person(&self, user_id: &str) -> Result<Option<(String, String)>, FakeError> {
        Ok(user_id
            .strip_prefix("macro|")
            .map(|email| (email.to_owned(), email.to_owned())))
    }

    async fn insert(&self, order: &Order) -> Result<(), FakeError> {
        self.orders.lock().unwrap().insert(order.id, order.clone());
        Ok(())
    }

    async fn set_paypal_order(&self, id: Uuid, paypal: &str) -> Result<(), FakeError> {
        let mut orders = self.orders.lock().unwrap();
        orders.get_mut(&id).ok_or(FakeError)?.paypal_order_id = Some(paypal.into());
        Ok(())
    }

    async fn order(&self, id: Uuid) -> Result<Option<Order>, FakeError> {
        Ok(self.orders.lock().unwrap().get(&id).cloned())
    }

    async fn by_paypal_order(&self, paypal: &str) -> Result<Option<Order>, FakeError> {
        Ok(self
            .orders
            .lock()
            .unwrap()
            .values()
            .find(|order| order.paypal_order_id.as_deref() == Some(paypal))
            .cloned())
    }

    async fn mark_paid(&self, id: Uuid, capture: &str, now: DateTime<Utc>) -> Result<bool, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if !matches!(order.status, OrderStatus::AwaitingPayment | OrderStatus::Canceled)
            || self.paid.lock().unwrap().iter().any(|(paid, _)| *paid == id)
        {
            return Ok(false);
        }
        order.status = OrderStatus::InProgress;
        order.paid_at = Some(now);
        self.paid.lock().unwrap().push((id, capture.into()));
        Ok(true)
    }

    async fn for_person(&self, user: &str, email: Option<&str>) -> Result<Vec<Order>, FakeError> {
        Ok(self
            .orders
            .lock()
            .unwrap()
            .values()
            .filter(|order| order.role(user, email).is_some())
            .cloned()
            .collect())
    }

    async fn thread(&self, id: Uuid) -> Result<Thread, FakeError> {
        Ok(self
            .threads
            .lock()
            .unwrap()
            .get(&id)
            .cloned()
            .unwrap_or_default())
    }

    async fn add_message(&self, id: Uuid, _: &str, message: &Message) -> Result<(), FakeError> {
        self.threads
            .lock()
            .unwrap()
            .entry(id)
            .or_default()
            .messages
            .push(message.clone());
        Ok(())
    }

    async fn deliver(
        &self,
        id: Uuid,
        from: OrderStatus,
        _: &str,
        delivery: &Delivery,
    ) -> Result<bool, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order.status != from {
            return Ok(false);
        }
        order.status = OrderStatus::Delivered;
        self.threads
            .lock()
            .unwrap()
            .entry(id)
            .or_default()
            .deliveries
            .push(delivery.clone());
        Ok(true)
    }

    async fn request_revision(&self, id: Uuid, _: &str, revision: &Revision) -> Result<bool, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order.status != OrderStatus::Delivered || order.revisions_used >= order.revisions_allowed {
            return Ok(false);
        }
        order.status = OrderStatus::InRevision;
        order.revisions_used += 1;
        self.threads
            .lock()
            .unwrap()
            .entry(id)
            .or_default()
            .revisions
            .push(revision.clone());
        Ok(true)
    }

    async fn set_status(
        &self,
        id: Uuid,
        from: OrderStatus,
        to: OrderStatus,
        _: DateTime<Utc>,
    ) -> Result<bool, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order.status != from {
            return Ok(false);
        }
        order.status = to;
        Ok(true)
    }
}

type Service = MarketplaceOrders<std::sync::Arc<FakeApi>, std::sync::Arc<FakeStore>>;

fn now() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 12, 12, 0, 0).unwrap()
}

fn service() -> (Service, std::sync::Arc<FakeApi>, std::sync::Arc<FakeStore>) {
    let api = std::sync::Arc::new(FakeApi {
        signature_valid: true,
        ..FakeApi::default()
    });
    let store = std::sync::Arc::new(FakeStore::default());
    (
        MarketplaceOrders::new(api.clone(), store.clone()),
        api,
        store,
    )
}

fn request(words: u32) -> CheckoutRequest {
    CheckoutRequest {
        store_slug: "reelroom".into(),
        listing_slug: "spokesperson".into(),
        package_key: "tier-1".into(),
        words: Some(words),
        brief: "A 30 second spot".into(),
    }
}

#[tokio::test]
async fn checkout_prices_on_the_server_and_returns_paypals_page() {
    let (orders, api, store) = service();
    let started = orders.checkout(BUYER, &request(400), ORIGIN, now()).await.unwrap();
    assert!(started.approve_url.starts_with("https://www.sandbox.paypal.com/"));
    let created = api.created.lock().unwrap()[0].clone();
    assert_eq!(created.amount_cents, 40_000);
    assert_eq!(created.order_id, started.order_id);
    assert_eq!(
        created.return_url,
        format!("{ORIGIN}/app/orders/{}?paypal=return", started.order_id)
    );
    let order = store.orders.lock().unwrap()[&started.order_id].clone();
    assert_eq!(order.status, OrderStatus::AwaitingPayment);
    assert_eq!(order.amount_cents, 40_000);
    assert_eq!(order.paypal_order_id.as_deref(), Some("PP1"));
    assert_eq!(order.seller_user_id.as_deref(), Some(SELLER));
}

#[tokio::test]
async fn checkout_refuses_unknown_packages_and_the_sellers_own_listing() {
    let (orders, _, _) = service();
    let mut unknown = request(0);
    unknown.package_key = "tier-9".into();
    assert!(matches!(
        orders.checkout(BUYER, &unknown, ORIGIN, now()).await,
        Err(OrderError::NotFound)
    ));
    assert!(matches!(
        orders.checkout(SELLER, &request(0), ORIGIN, now()).await,
        Err(OrderError::Invalid(_))
    ));
}

/// Must not break: a buyer who approved at PayPal and comes back is paid
/// exactly once, however often the return and the webhook arrive.
#[tokio::test]
async fn an_approved_order_is_captured_once_and_marked_paid() {
    let (orders, api, store) = service();
    let started = orders.checkout(BUYER, &request(0), ORIGIN, now()).await.unwrap();
    // Before approval nothing is paid.
    assert_eq!(
        orders.returned(BUYER, started.order_id, now()).await.unwrap(),
        OrderStatus::AwaitingPayment
    );
    api.approve("PP1");
    assert_eq!(
        orders.returned(BUYER, started.order_id, now()).await.unwrap(),
        OrderStatus::InProgress
    );
    // A repeat return and the webhook change nothing and capture nothing.
    assert_eq!(
        orders.returned(BUYER, started.order_id, now()).await.unwrap(),
        OrderStatus::InProgress
    );
    let event = r#"{"event_type":"PAYMENT.CAPTURE.COMPLETED","resource":{"id":"CAP-PP1","supplementary_data":{"related_ids":{"order_id":"PP1"}}}}"#;
    orders
        .webhook(&WebhookSignature::default(), event, now())
        .await
        .unwrap();
    assert_eq!(api.captures.lock().unwrap().len(), 1);
    assert_eq!(
        api.captures.lock().unwrap()[0],
        ("PP1".to_owned(), started.order_id.to_string())
    );
    assert_eq!(
        *store.paid.lock().unwrap(),
        vec![(started.order_id, "CAP-PP1".to_owned())]
    );
}

#[tokio::test]
async fn the_webhook_alone_captures_an_approved_order() {
    let (orders, api, store) = service();
    let started = orders.checkout(BUYER, &request(0), ORIGIN, now()).await.unwrap();
    api.approve("PP1");
    let event = r#"{"event_type":"CHECKOUT.ORDER.APPROVED","resource":{"id":"PP1"}}"#;
    assert!(is_order_event(event));
    orders
        .webhook(&WebhookSignature::default(), event, now())
        .await
        .unwrap();
    assert_eq!(
        store.orders.lock().unwrap()[&started.order_id].status,
        OrderStatus::InProgress
    );
}

#[tokio::test]
async fn a_short_capture_never_marks_an_order_paid() {
    let (orders, api, store) = service();
    let started = orders.checkout(BUYER, &request(0), ORIGIN, now()).await.unwrap();
    *api.capture_cents.lock().unwrap() = Some(100);
    api.approve("PP1");
    assert!(orders.returned(BUYER, started.order_id, now()).await.is_err());
    assert_eq!(
        store.orders.lock().unwrap()[&started.order_id].status,
        OrderStatus::AwaitingPayment
    );
    assert!(store.paid.lock().unwrap().is_empty());
}

#[tokio::test]
async fn an_unsigned_webhook_and_other_peoples_orders_do_nothing() {
    let (orders, api, store) = service();
    let started = orders.checkout(BUYER, &request(0), ORIGIN, now()).await.unwrap();
    api.approve("PP1");
    let forged = std::sync::Arc::new(FakeApi::default());
    let unsigned = MarketplaceOrders::new(forged, store.clone());
    let event = r#"{"event_type":"CHECKOUT.ORDER.APPROVED","resource":{"id":"PP1"}}"#;
    assert!(matches!(
        unsigned.webhook(&WebhookSignature::default(), event, now()).await,
        Err(OrderError::InvalidSignature)
    ));
    // Not ours: fine, nothing happens.
    let other = r#"{"event_type":"CHECKOUT.ORDER.APPROVED","resource":{"id":"PP404"}}"#;
    orders
        .webhook(&WebhookSignature::default(), other, now())
        .await
        .unwrap();
    assert!(matches!(
        orders.returned(STRANGER, started.order_id, now()).await,
        Err(OrderError::NotFound)
    ));
    assert!(matches!(
        orders.get(STRANGER, started.order_id).await,
        Err(OrderError::NotFound)
    ));
    assert_eq!(
        store.orders.lock().unwrap()[&started.order_id].status,
        OrderStatus::AwaitingPayment
    );
    assert!(!is_order_event(
        r#"{"event_type":"BILLING.SUBSCRIPTION.ACTIVATED","resource":{"id":"I-1"}}"#
    ));
}

#[tokio::test]
async fn an_approved_order_is_never_cancelled() {
    let (orders, api, store) = service();
    let started = orders.checkout(BUYER, &request(0), ORIGIN, now()).await.unwrap();
    api.approve("PP1");
    assert!(matches!(
        orders
            .close(BUYER, started.order_id, Action::Cancel, now())
            .await,
        Err(OrderError::Conflict)
    ));
    assert_eq!(
        store.orders.lock().unwrap()[&started.order_id].status,
        OrderStatus::InProgress
    );
    // An unpaid one is.
    let second = orders.checkout(BUYER, &request(0), ORIGIN, now()).await.unwrap();
    let detail = orders
        .close(BUYER, second.order_id, Action::Cancel, now())
        .await
        .unwrap();
    assert_eq!(detail.view.order.status, OrderStatus::Canceled);
}

#[tokio::test]
async fn a_pending_capture_is_never_cancelled_or_marked_paid() {
    let (orders, api, store) = service();
    let started = orders.checkout(BUYER, &request(0), ORIGIN, now()).await.unwrap();
    api.approve("PP1");
    *api.capture_status.lock().unwrap() = Some("PENDING");
    assert!(matches!(
        orders
            .close(BUYER, started.order_id, Action::Cancel, now())
            .await,
        Err(OrderError::Conflict)
    ));
    assert!(matches!(
        orders.resume(BUYER, started.order_id, now()).await,
        Err(OrderError::Conflict)
    ));
    assert_eq!(
        store.orders.lock().unwrap()[&started.order_id].status,
        OrderStatus::AwaitingPayment
    );
    assert!(store.paid.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_capture_that_lands_after_a_cancel_still_pays_the_order() {
    let (orders, api, store) = service();
    let started = orders.checkout(BUYER, &request(0), ORIGIN, now()).await.unwrap();
    api.approve("PP1");
    let read = store.orders.lock().unwrap()[&started.order_id].clone();
    // The cancel's write lands between this settle's read and its mark.
    store.orders.lock().unwrap().get_mut(&started.order_id).unwrap().status = OrderStatus::Canceled;
    let settled = orders.settle(&read, now()).await.unwrap();
    assert_eq!(settled.status, OrderStatus::InProgress);
    assert_eq!(store.paid.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn an_unpaid_order_resumes_at_paypal_until_it_is_paid() {
    let (orders, api, _) = service();
    let started = orders.checkout(BUYER, &request(0), ORIGIN, now()).await.unwrap();
    assert_eq!(
        orders.resume(BUYER, started.order_id, now()).await.unwrap(),
        started.approve_url
    );
    assert!(matches!(
        orders.resume(SELLER, started.order_id, now()).await,
        Err(OrderError::Refused(StepRefused::WrongParty))
    ));
    api.approve("PP1");
    assert!(matches!(
        orders.resume(BUYER, started.order_id, now()).await,
        Err(OrderError::Conflict)
    ));
}

#[tokio::test]
async fn a_checkout_paypal_refuses_leaves_no_order_waiting() {
    let api = std::sync::Arc::new(FakeApi {
        create_fails: true,
        signature_valid: true,
        ..FakeApi::default()
    });
    let store = std::sync::Arc::new(FakeStore::default());
    let orders: Service = MarketplaceOrders::new(api, store.clone());
    assert!(matches!(
        orders.checkout(BUYER, &request(0), ORIGIN, now()).await,
        Err(OrderError::Upstream(_))
    ));
    let statuses: Vec<_> = store.orders.lock().unwrap().values().map(|order| order.status).collect();
    assert_eq!(statuses, vec![OrderStatus::Canceled]);
}

#[tokio::test]
async fn deliver_revise_and_accept_follow_the_parties() {
    let (orders, api, _) = service();
    let started = orders.checkout(BUYER, &request(0), ORIGIN, now()).await.unwrap();
    api.approve("PP1");
    orders.returned(BUYER, started.order_id, now()).await.unwrap();
    let id = started.order_id;
    let file = DeliveryFile {
        kind: FileKind::Document,
        ref_id: "doc-1".into(),
        name: "cut.mp4".into(),
        linked: false,
    };

    // The buyer cannot deliver; the seller can.
    assert!(matches!(
        orders.deliver(BUYER, id, "here", vec![file.clone()], now()).await,
        Err(OrderError::Refused(StepRefused::WrongParty))
    ));
    let detail = orders
        .deliver(SELLER, id, "First cut", vec![file.clone()], now())
        .await
        .unwrap();
    assert_eq!(detail.view.order.status, OrderStatus::Delivered);
    assert_eq!(detail.view.role, Role::Seller);
    assert_eq!(detail.deliveries[0].sequence, 1);
    assert_eq!(detail.view.actions, vec![Action::Message]);

    let detail = orders
        .request_revision(BUYER, id, "Shorter intro", now())
        .await
        .unwrap();
    assert_eq!(detail.view.order.status, OrderStatus::InRevision);
    assert_eq!(detail.view.order.revisions_used, 1);

    let detail = orders
        .deliver(SELLER, id, "Second cut", vec![file], now())
        .await
        .unwrap();
    assert_eq!(detail.deliveries[1].sequence, 2);
    // The one revision is used: the buyer can only accept (or write).
    let detail = orders.get(BUYER, id).await.unwrap();
    assert_eq!(detail.view.actions, vec![Action::Message, Action::Accept]);
    assert!(matches!(
        orders.request_revision(BUYER, id, "Again", now()).await,
        Err(OrderError::Refused(StepRefused::NoRevisionsLeft))
    ));
    let detail = orders.close(BUYER, id, Action::Accept, now()).await.unwrap();
    assert_eq!(detail.view.order.status, OrderStatus::Complete);

    let detail = orders.message(BUYER, id, "Thanks!", now()).await.unwrap();
    assert_eq!(detail.messages[0].author_role, Role::Buyer);
    assert_eq!(orders.list(SELLER).await.unwrap()[0].role, Role::Seller);
    assert_eq!(orders.list(BUYER).await.unwrap()[0].role, Role::Buyer);
    assert!(orders.list(STRANGER).await.unwrap().is_empty());
}

#[test]
fn an_imported_order_is_the_buyers_by_email_until_they_have_an_account() {
    let order = Order {
        id: Uuid::nil(),
        store_slug: String::new(),
        listing_slug: String::new(),
        title: String::new(),
        package_key: String::new(),
        package_title: String::new(),
        words: None,
        amount_cents: 1,
        currency: "USD".into(),
        buyer_user_id: None,
        buyer_email: Some("Buyer@Example.com".into()),
        buyer_name: String::new(),
        seller_user_id: Some(SELLER.into()),
        seller_name: String::new(),
        brief: String::new(),
        status: OrderStatus::Complete,
        delivery_days: 0,
        revisions_allowed: 0,
        revisions_used: 0,
        paypal_order_id: None,
        due_at: None,
        paid_at: None,
        created_at: now(),
    };
    assert_eq!(
        order.role(BUYER, Some("buyer@example.com")),
        Some(Role::Buyer)
    );
    assert_eq!(order.role(STRANGER, Some("stranger@example.com")), None);
    assert_eq!(order.role(SELLER, None), Some(Role::Seller));
}
