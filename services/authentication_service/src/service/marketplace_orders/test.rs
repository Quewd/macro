//! Checkout and orders end to end over fakes of PayPal and the store.

use std::collections::HashMap;
use std::sync::Mutex;

use chrono::TimeZone;

use super::*;
use crate::domain::marketplace_orders::{CaptureFacts, WordPricing};

const BUYER: &str = "macro|buyer@example.com";
const SELLER: &str = "macro|seller@example.com";
const STRANGER: &str = "macro|stranger@example.com";
/// An account whose email is not proven.
const UNVERIFIED: &str = "macro|unverified@example.com";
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

    async fn create_order(
        &self,
        request: &NewPayPalOrder,
    ) -> Result<CreatedPayPalOrder, FakeError> {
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
                approve_url: Some(format!(
                    "https://www.sandbox.paypal.com/checkoutnow?token={id}"
                )),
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
    /// (order, key) notices recorded, as the unique table.
    notices: Mutex<std::collections::HashSet<(Uuid, String)>>,
}

/// Notices sent, in order.
#[derive(Default)]
struct FakeNotifier {
    sent: Mutex<Vec<OrderNotice>>,
}

impl OrderNotifier for std::sync::Arc<FakeNotifier> {
    async fn notify(&self, notice: OrderNotice) -> anyhow::Result<()> {
        self.sent.lock().unwrap().push(notice);
        Ok(())
    }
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
            revision_count: Some(1),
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

    async fn person(&self, user_id: &str) -> Result<Option<Person>, FakeError> {
        Ok(user_id.strip_prefix("macro|").map(|email| Person {
            email: email.to_owned(),
            name: email.to_owned(),
            email_verified: user_id != UNVERIFIED,
        }))
    }

    async fn claim(&self, user_id: &str, email: &str) -> Result<u64, FakeError> {
        let mut claimed = 0;
        for order in self.orders.lock().unwrap().values_mut() {
            if order.buyer_user_id.is_none()
                && order
                    .buyer_email
                    .as_deref()
                    .is_some_and(|mine| mine.eq_ignore_ascii_case(email))
            {
                order.buyer_user_id = Some(user_id.to_owned());
                claimed += 1;
            }
        }
        Ok(claimed)
    }

    async fn insert(&self, order: &Order) -> Result<(), FakeError> {
        self.orders.lock().unwrap().insert(order.id, order.clone());
        Ok(())
    }

    async fn set_paypal_order(&self, id: Uuid, paypal: &str, url: &str) -> Result<(), FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        order.paypal_order_id = Some(paypal.into());
        order.paypal_approve_url = Some(url.into());
        Ok(())
    }

    async fn by_capture(&self, capture: &str) -> Result<Option<Order>, FakeError> {
        Ok(self
            .orders
            .lock()
            .unwrap()
            .values()
            .find(|order| order.paypal_capture_id.as_deref() == Some(capture))
            .cloned())
    }

    async fn mark_refunded(&self, id: Uuid, _: DateTime<Utc>) -> Result<bool, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order.paypal_capture_id.is_none() || order.status == OrderStatus::Refunded {
            return Ok(false);
        }
        order.status = OrderStatus::Refunded;
        Ok(true)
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

    async fn mark_paid(
        &self,
        id: Uuid,
        capture: &str,
        now: DateTime<Utc>,
    ) -> Result<bool, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if !matches!(
            order.status,
            OrderStatus::AwaitingPayment | OrderStatus::Canceled
        ) || self
            .paid
            .lock()
            .unwrap()
            .iter()
            .any(|(paid, _)| *paid == id)
        {
            return Ok(false);
        }
        // As the store: no brief, no clock.
        order.status = crate::domain::marketplace_orders::status_after_payment(&order.brief);
        order.due_at = (order.status == OrderStatus::InProgress)
            .then(|| now + chrono::Duration::days(i64::from(order.delivery_days)));
        order.paid_at = Some(now);
        order.paypal_capture_id = Some(capture.into());
        self.paid.lock().unwrap().push((id, capture.into()));
        Ok(true)
    }

    async fn for_person(&self, user: &str) -> Result<Vec<Order>, FakeError> {
        Ok(self
            .orders
            .lock()
            .unwrap()
            .values()
            .filter(|order| order.role(user).is_some())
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
        _: &str,
        delivery: &Delivery,
    ) -> Result<Delivered, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order.status != from {
            return Ok(Delivered::StatusChanged);
        }
        if delivery
            .files
            .iter()
            .any(|file| file.ref_id.starts_with("not-mine"))
        {
            return Ok(Delivered::NotSellersFiles);
        }
        order.status = OrderStatus::Delivered;
        order.delivered_at = Some(delivery.created_at);
        self.threads
            .lock()
            .unwrap()
            .entry(id)
            .or_default()
            .deliveries
            .push(delivery.clone());
        Ok(Delivered::Done)
    }

    async fn request_revision(
        &self,
        id: Uuid,
        _: &str,
        revision: &Revision,
    ) -> Result<bool, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order.status != OrderStatus::Delivered
            || !marketplace_orders::revisions_left(order.state())
        {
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

    async fn submit_requirements(
        &self,
        id: Uuid,
        brief: &str,
        now: DateTime<Utc>,
    ) -> Result<bool, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order.status != OrderStatus::AwaitingRequirements {
            return Ok(false);
        }
        order.status = OrderStatus::InProgress;
        order.brief = brief.into();
        order.requirements_submitted_at = Some(now);
        order.due_at = Some(now + chrono::Duration::days(i64::from(order.delivery_days)));
        Ok(true)
    }

    async fn link_task(&self, id: Uuid, seller: &str, task: &str) -> Result<Linked, FakeError> {
        if task.starts_with("not-mine") {
            return Ok(Linked::NotSellersTask);
        }
        let mut orders = self.orders.lock().unwrap();
        if orders
            .values()
            .any(|other| other.id != id && other.task_id.as_deref() == Some(task))
        {
            return Ok(Linked::Taken);
        }
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order.seller_user_id.as_deref() != Some(seller)
            || order
                .task_id
                .as_deref()
                .is_some_and(|linked| linked != task)
        {
            return Ok(Linked::Taken);
        }
        order.task_id = Some(task.into());
        Ok(Linked::Done)
    }

    async fn remind_requirements(
        &self,
        id: Uuid,
        seller: &str,
        message: &Message,
    ) -> Result<Reminded, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let Some(order) = orders.get_mut(&id) else {
            return Ok(Reminded::NotWaiting);
        };
        if order.seller_user_id.as_deref() != Some(seller)
            || order.status != OrderStatus::AwaitingRequirements
        {
            return Ok(Reminded::NotWaiting);
        }
        if !self
            .notices
            .lock()
            .unwrap()
            .insert((id, marketplace_orders::MANUAL_REMINDER_KEY.to_owned()))
        {
            return Ok(Reminded::AlreadySent);
        }
        order.requirements_reminded_at = Some(message.created_at);
        self.threads
            .lock()
            .unwrap()
            .entry(id)
            .or_default()
            .messages
            .push(message.clone());
        Ok(Reminded::Sent {
            buyer_user_id: order.buyer_user_id.clone(),
        })
    }

    async fn skip_requirements(
        &self,
        id: Uuid,
        seller: &str,
        note: &Message,
    ) -> Result<bool, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order.seller_user_id.as_deref() != Some(seller)
            || order.status != OrderStatus::AwaitingRequirements
        {
            return Ok(false);
        }
        order.status = OrderStatus::InProgress;
        order.requirements_skipped_at = Some(note.created_at);
        order.due_at =
            Some(note.created_at + chrono::Duration::days(i64::from(order.delivery_days)));
        self.threads
            .lock()
            .unwrap()
            .entry(id)
            .or_default()
            .messages
            .push(note.clone());
        Ok(true)
    }

    async fn record_notice(
        &self,
        id: Uuid,
        key: &str,
        recipient: &str,
        _: DateTime<Utc>,
    ) -> Result<bool, FakeError> {
        let orders = self.orders.lock().unwrap();
        let Some(order) = orders.get(&id) else {
            return Ok(false);
        };
        if order.status != OrderStatus::AwaitingRequirements
            || (order.buyer_user_id.as_deref() != Some(recipient)
                && order.seller_user_id.as_deref() != Some(recipient))
        {
            return Ok(false);
        }
        Ok(self.notices.lock().unwrap().insert((id, key.to_owned())))
    }

    async fn awaiting_requirements(
        &self,
        from: DateTime<Utc>,
        to: DateTime<Utc>,
        limit: i64,
    ) -> Result<Vec<Order>, FakeError> {
        let mut found: Vec<Order> = self
            .orders
            .lock()
            .unwrap()
            .values()
            .filter(|order| {
                order.status == OrderStatus::AwaitingRequirements
                    && order.paid_at.is_some_and(|paid| paid >= from && paid <= to)
            })
            .cloned()
            .collect();
        found.sort_by_key(|order| order.paid_at);
        found.truncate(usize::try_from(limit).unwrap_or(0));
        Ok(found)
    }

    async fn cancel_without_brief(
        &self,
        id: Uuid,
        paid_before: DateTime<Utc>,
        note: &Message,
    ) -> Result<bool, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order.status != OrderStatus::AwaitingRequirements
            || order.requirements_skipped_at.is_some()
            || order.paid_at.is_none_or(|paid| paid > paid_before)
        {
            return Ok(false);
        }
        order.status = OrderStatus::Canceled;
        self.threads
            .lock()
            .unwrap()
            .entry(id)
            .or_default()
            .messages
            .push(note.clone());
        Ok(true)
    }

    async fn delivered(&self, to: DateTime<Utc>, limit: i64) -> Result<Vec<Order>, FakeError> {
        let mut found: Vec<Order> = self
            .orders
            .lock()
            .unwrap()
            .values()
            .filter(|order| {
                order.status == OrderStatus::Delivered
                    && order.delivered_at.is_some_and(|at| at <= to)
            })
            .cloned()
            .collect();
        found.sort_by_key(|order| order.delivered_at);
        found.truncate(usize::try_from(limit).unwrap_or(0));
        Ok(found)
    }

    async fn record_review_notice(
        &self,
        id: Uuid,
        key: &str,
        recipient: &str,
        delivered_at: DateTime<Utc>,
        _: DateTime<Utc>,
    ) -> Result<bool, FakeError> {
        let orders = self.orders.lock().unwrap();
        let Some(order) = orders.get(&id) else {
            return Ok(false);
        };
        if order.status != OrderStatus::Delivered
            || order.delivered_at != Some(delivered_at)
            || (order.buyer_user_id.as_deref() != Some(recipient)
                && order.seller_user_id.as_deref() != Some(recipient))
        {
            return Ok(false);
        }
        Ok(self.notices.lock().unwrap().insert((id, key.to_owned())))
    }

    async fn auto_complete(
        &self,
        id: Uuid,
        delivered_at: DateTime<Utc>,
        note: &Message,
    ) -> Result<bool, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order.status != OrderStatus::Delivered || order.delivered_at != Some(delivered_at) {
            return Ok(false);
        }
        order.status = OrderStatus::Complete;
        order.auto_completed_at = Some(note.created_at);
        self.threads
            .lock()
            .unwrap()
            .entry(id)
            .or_default()
            .messages
            .push(note.clone());
        Ok(true)
    }

    async fn request_extension(
        &self,
        id: Uuid,
        seller: &str,
        request: &Extension,
    ) -> Result<bool, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order.seller_user_id.as_deref() != Some(seller)
            || !matches!(
                order.status,
                OrderStatus::InProgress | OrderStatus::InRevision
            )
            || order
                .due_at
                .is_none_or(|due| request.proposed_due_at <= due)
            || order.extension_requested_at.is_some()
        {
            return Ok(false);
        }
        order.extension_requested_at = Some(request.requested_at);
        order.extension_due_at = Some(request.proposed_due_at);
        order.extension_reason = Some(request.reason.clone());
        let mut stored = request.clone();
        stored.previous_due_at = order.due_at.unwrap();
        self.threads
            .lock()
            .unwrap()
            .entry(id)
            .or_default()
            .extensions
            .push(stored);
        Ok(true)
    }

    async fn end_extension(
        &self,
        id: Uuid,
        by_buyer: Option<&str>,
        outcome: crate::domain::marketplace_orders::ExtensionOutcome,
        requested_before: DateTime<Utc>,
        now: DateTime<Utc>,
    ) -> Result<Option<Uuid>, FakeError> {
        let mut orders = self.orders.lock().unwrap();
        let order = orders.get_mut(&id).ok_or(FakeError)?;
        if order
            .extension_requested_at
            .is_none_or(|at| at > requested_before)
            || !matches!(
                order.status,
                OrderStatus::InProgress | OrderStatus::InRevision | OrderStatus::Delivered
            )
            || by_buyer.is_some_and(|buyer| order.buyer_user_id.as_deref() != Some(buyer))
        {
            return Ok(None);
        }
        if outcome != crate::domain::marketplace_orders::ExtensionOutcome::Declined
            && order.extension_due_at > order.due_at
        {
            order.due_at = order.extension_due_at;
        }
        order.extension_requested_at = None;
        order.extension_due_at = None;
        order.extension_reason = None;
        let mut threads = self.threads.lock().unwrap();
        let pending = threads
            .entry(id)
            .or_default()
            .extensions
            .iter_mut()
            .find(|request| request.outcome.is_none());
        Ok(pending.map(|request| {
            request.outcome = Some(outcome);
            request.decided_at = Some(now);
            request.id
        }))
    }

    async fn unanswered_extensions(
        &self,
        before: DateTime<Utc>,
        limit: i64,
    ) -> Result<Vec<Order>, FakeError> {
        let mut found: Vec<Order> = self
            .orders
            .lock()
            .unwrap()
            .values()
            .filter(|order| order.extension_requested_at.is_some_and(|at| at <= before))
            .cloned()
            .collect();
        found.sort_by_key(|order| order.extension_requested_at);
        found.truncate(usize::try_from(limit).unwrap_or(0));
        Ok(found)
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
        // As the store: a captured order is never cancelled.
        if order.status != from
            || (to == OrderStatus::Canceled && order.paypal_capture_id.is_some())
        {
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
    let started = orders
        .checkout(BUYER, &request(400), ORIGIN, now())
        .await
        .unwrap();
    assert!(
        started
            .approve_url
            .starts_with("https://www.sandbox.paypal.com/")
    );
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
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    // Before approval nothing is paid.
    assert_eq!(
        orders
            .returned(BUYER, started.order_id, now())
            .await
            .unwrap(),
        OrderStatus::AwaitingPayment
    );
    api.approve("PP1");
    assert_eq!(
        orders
            .returned(BUYER, started.order_id, now())
            .await
            .unwrap(),
        OrderStatus::InProgress
    );
    // A repeat return and the webhook change nothing and capture nothing.
    assert_eq!(
        orders
            .returned(BUYER, started.order_id, now())
            .await
            .unwrap(),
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
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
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
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    *api.capture_cents.lock().unwrap() = Some(100);
    api.approve("PP1");
    assert!(
        orders
            .returned(BUYER, started.order_id, now())
            .await
            .is_err()
    );
    assert_eq!(
        store.orders.lock().unwrap()[&started.order_id].status,
        OrderStatus::AwaitingPayment
    );
    assert!(store.paid.lock().unwrap().is_empty());
}

#[tokio::test]
async fn an_unsigned_webhook_and_other_peoples_orders_do_nothing() {
    let (orders, api, store) = service();
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    api.approve("PP1");
    let forged = std::sync::Arc::new(FakeApi::default());
    let unsigned = MarketplaceOrders::new(forged, store.clone());
    let event = r#"{"event_type":"CHECKOUT.ORDER.APPROVED","resource":{"id":"PP1"}}"#;
    assert!(matches!(
        unsigned
            .webhook(&WebhookSignature::default(), event, now())
            .await,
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
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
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
    let second = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    let detail = orders
        .close(BUYER, second.order_id, Action::Cancel, now())
        .await
        .unwrap();
    assert_eq!(detail.view.order.status, OrderStatus::Canceled);
}

#[tokio::test]
async fn a_pending_capture_is_never_cancelled_or_marked_paid() {
    let (orders, api, store) = service();
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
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
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    api.approve("PP1");
    let read = store.orders.lock().unwrap()[&started.order_id].clone();
    // The cancel's write lands between this settle's read and its mark.
    store
        .orders
        .lock()
        .unwrap()
        .get_mut(&started.order_id)
        .unwrap()
        .status = OrderStatus::Canceled;
    let settled = orders.settle(&read, now()).await.unwrap();
    assert_eq!(settled.status, OrderStatus::InProgress);
    assert_eq!(store.paid.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn an_unpaid_order_resumes_at_paypal_until_it_is_paid() {
    let (orders, api, _) = service();
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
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
    let statuses: Vec<_> = store
        .orders
        .lock()
        .unwrap()
        .values()
        .map(|order| order.status)
        .collect();
    assert_eq!(statuses, vec![OrderStatus::Canceled]);
}

#[tokio::test]
async fn deliver_revise_and_accept_follow_the_parties() {
    let (orders, api, _) = service();
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    api.approve("PP1");
    orders
        .returned(BUYER, started.order_id, now())
        .await
        .unwrap();
    let id = started.order_id;
    let file = DeliveryFile {
        kind: FileKind::Document,
        ref_id: "doc-1".into(),
        name: "cut.mp4".into(),
        linked: false,
    };

    // The buyer cannot deliver; the seller can.
    assert!(matches!(
        orders
            .deliver(BUYER, id, "here", vec![file.clone()], now())
            .await,
        Err(OrderError::Refused(StepRefused::WrongParty))
    ));
    let detail = orders
        .deliver(SELLER, id, "First cut", vec![file.clone()], now())
        .await
        .unwrap();
    assert_eq!(detail.view.order.status, OrderStatus::Delivered);
    assert_eq!(detail.view.role, Role::Seller);
    assert_eq!(detail.deliveries[0].sequence, 1);
    // The seller may send a new delivery while this one is under review.
    assert_eq!(
        detail.view.actions,
        vec![Action::Message, Action::Deliver, Action::LinkTask]
    );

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
    let detail = orders
        .close(BUYER, id, Action::Accept, now())
        .await
        .unwrap();
    assert_eq!(detail.view.order.status, OrderStatus::Complete);

    let detail = orders.message(BUYER, id, "Thanks!", now()).await.unwrap();
    assert_eq!(detail.messages[0].author_role, Author::Buyer);
    assert_eq!(orders.list(SELLER).await.unwrap()[0].role, Role::Seller);
    assert_eq!(orders.list(BUYER).await.unwrap()[0].role, Role::Buyer);
    assert!(orders.list(STRANGER).await.unwrap().is_empty());
}

fn imported(email: &str) -> Order {
    Order {
        id: Uuid::now_v7(),
        store_slug: "reelroom".into(),
        listing_slug: "spokesperson".into(),
        title: "Spokesperson video".into(),
        package_key: "tier-1".into(),
        package_title: "Basic".into(),
        words: None,
        amount_cents: 15_000,
        currency: "USD".into(),
        buyer_user_id: None,
        buyer_email: Some(email.into()),
        buyer_name: "Buyer".into(),
        seller_user_id: Some(SELLER.into()),
        seller_name: "Seller".into(),
        brief: String::new(),
        status: OrderStatus::Complete,
        delivery_days: 0,
        revisions_allowed: 0,
        revisions_used: 0,
        paypal_order_id: None,
        paypal_approve_url: None,
        paypal_capture_id: None,
        due_at: None,
        paid_at: None,
        requirements_submitted_at: None,
        requirements_reminded_at: None,
        requirements_skipped_at: None,
        delivered_at: None,
        auto_completed_at: None,
        extension_requested_at: None,
        extension_due_at: None,
        extension_reason: None,
        task_id: None,
        created_at: now(),
    }
}

/// An imported order goes to the account with its email only once that
/// account proved the email; an unproven sign-in with the same address sees
/// nothing.
#[tokio::test]
async fn an_imported_order_is_claimed_only_by_a_verified_email() {
    let (orders, _, store) = service();
    let unproven = imported("Unverified@Example.com");
    let proven = imported("Buyer@Example.com");
    for order in [&unproven, &proven] {
        store.orders.lock().unwrap().insert(order.id, order.clone());
    }
    assert!(orders.list(UNVERIFIED).await.unwrap().is_empty());
    assert!(matches!(
        orders.get(UNVERIFIED, unproven.id).await,
        Err(OrderError::NotFound)
    ));
    assert_eq!(
        store.orders.lock().unwrap()[&unproven.id].buyer_user_id,
        None
    );

    let mine = orders.list(BUYER).await.unwrap();
    assert_eq!(mine.len(), 1);
    assert_eq!(mine[0].order.id, proven.id);
    assert_eq!(mine[0].role, Role::Buyer);
    assert_eq!(
        store.orders.lock().unwrap()[&proven.id]
            .buyer_user_id
            .as_deref(),
        Some(BUYER)
    );
    assert!(matches!(
        orders.get(STRANGER, proven.id).await,
        Err(OrderError::NotFound)
    ));
}

/// PayPal's refund (or reversal) of the paying capture closes the order as
/// refunded; a partial refund leaves it as it is.
#[tokio::test]
async fn a_full_refund_marks_the_order_refunded_and_a_partial_one_does_not() {
    let (orders, api, store) = service();
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    api.approve("PP1");
    orders
        .returned(BUYER, started.order_id, now())
        .await
        .unwrap();
    let refund = r#"{"event_type":"PAYMENT.CAPTURE.REFUNDED","resource":{"id":"REF-1","links":[{"rel":"up","href":"https://api.sandbox.paypal.com/v2/payments/captures/CAP-PP1"}]}}"#;
    assert!(is_order_event(refund));

    api.orders.lock().unwrap().get_mut("PP1").unwrap().captures[0].status =
        "PARTIALLY_REFUNDED".into();
    orders
        .webhook(&WebhookSignature::default(), refund, now())
        .await
        .unwrap();
    assert_eq!(
        store.orders.lock().unwrap()[&started.order_id].status,
        OrderStatus::InProgress
    );

    api.orders.lock().unwrap().get_mut("PP1").unwrap().captures[0].status = "REFUNDED".into();
    orders
        .webhook(&WebhookSignature::default(), refund, now())
        .await
        .unwrap();
    let order = store.orders.lock().unwrap()[&started.order_id].clone();
    assert_eq!(order.status, OrderStatus::Refunded);
    assert!(
        orders
            .get(BUYER, order.id)
            .await
            .unwrap()
            .view
            .actions
            .is_empty()
    );
}

/// The approval page is stored: the buyer can resume paying even when
/// PayPal's order no longer lists it.
#[tokio::test]
async fn resume_uses_the_stored_approval_page() {
    let (orders, api, store) = service();
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    assert_eq!(
        store.orders.lock().unwrap()[&started.order_id]
            .paypal_approve_url
            .as_deref(),
        Some(started.approve_url.as_str())
    );
    api.orders
        .lock()
        .unwrap()
        .get_mut("PP1")
        .unwrap()
        .approve_url = None;
    assert_eq!(
        orders.resume(BUYER, started.order_id, now()).await.unwrap(),
        started.approve_url
    );
}

/// A seller can deliver only documents they own; nothing is written otherwise.
#[tokio::test]
async fn a_delivery_of_someone_elses_document_is_refused() {
    let (orders, api, store) = service();
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    api.approve("PP1");
    orders
        .returned(BUYER, started.order_id, now())
        .await
        .unwrap();
    let file = DeliveryFile {
        kind: FileKind::Document,
        ref_id: "not-mine-1".into(),
        name: "cut.mp4".into(),
        linked: false,
    };
    assert!(matches!(
        orders
            .deliver(SELLER, started.order_id, "", vec![file], now())
            .await,
        Err(OrderError::Invalid(_))
    ));
    assert_eq!(
        store.orders.lock().unwrap()[&started.order_id].status,
        OrderStatus::InProgress
    );
}

/// The page shows the server's price, the same one checkout charges.
#[tokio::test]
async fn the_quote_is_the_price_checkout_charges() {
    let (orders, api, _) = service();
    let quote = orders.quote(&request(400)).await.unwrap();
    assert_eq!(quote.amount_cents, 40_000);
    assert_eq!(quote.currency, "USD");
    assert_eq!(quote.revisions, 1);
    orders
        .checkout(BUYER, &request(400), ORIGIN, now())
        .await
        .unwrap();
    assert_eq!(
        api.created.lock().unwrap()[0].amount_cents,
        quote.amount_cents
    );
    let mut unknown = request(0);
    unknown.package_key = "tier-9".into();
    assert!(matches!(
        orders.quote(&unknown).await,
        Err(OrderError::NotFound)
    ));
}

fn request_without_brief() -> CheckoutRequest {
    CheckoutRequest {
        brief: "   ".into(),
        ..request(0)
    }
}

/// Must not break: a paid order without requirements has no due date (no
/// clock), and the buyer's requirements start the clock exactly once.
#[tokio::test]
async fn the_clock_starts_only_when_the_requirements_arrive() {
    let (orders, api, _) = service();
    let started = orders
        .checkout(BUYER, &request_without_brief(), ORIGIN, now())
        .await
        .unwrap();
    let id = started.order_id;
    api.approve("PP1");
    assert_eq!(
        orders.returned(BUYER, id, now()).await.unwrap(),
        OrderStatus::AwaitingRequirements
    );
    let waiting = orders.get(SELLER, id).await.unwrap();
    assert_eq!(waiting.view.order.due_at, None, "no requirements, no clock");
    assert_eq!(
        waiting.view.actions,
        vec![
            Action::Message,
            Action::LinkTask,
            Action::RemindRequirements,
            Action::SkipRequirements
        ],
        "the seller cannot deliver before the requirements"
    );
    assert_eq!(
        orders.get(BUYER, id).await.unwrap().view.actions,
        vec![Action::SubmitRequirements, Action::Message]
    );

    // Only the buyer sends them, and not empty.
    assert!(matches!(
        orders
            .submit_requirements(SELLER, id, "Script", now())
            .await,
        Err(OrderError::Refused(StepRefused::WrongParty))
    ));
    assert!(matches!(
        orders.submit_requirements(BUYER, id, "  ", now()).await,
        Err(OrderError::Invalid(_))
    ));

    let later = now() + chrono::Duration::hours(30);
    let detail = orders
        .submit_requirements(BUYER, id, "30s spot, warm tone", later)
        .await
        .unwrap();
    assert_eq!(detail.view.order.status, OrderStatus::InProgress);
    assert_eq!(detail.view.order.brief, "30s spot, warm tone");
    // Due = submitted + the package's 2 delivery days, not paid + 2.
    assert_eq!(
        detail.view.order.due_at,
        Some(later + chrono::Duration::days(2))
    );
    assert_eq!(detail.view.order.requirements_submitted_at, Some(later));

    // A second submit never restarts the clock.
    assert!(matches!(
        orders
            .submit_requirements(BUYER, id, "Changed", later + chrono::Duration::days(1))
            .await,
        Err(OrderError::Refused(StepRefused::WrongStatus))
    ));
    assert_eq!(
        orders.get(BUYER, id).await.unwrap().view.order.due_at,
        Some(later + chrono::Duration::days(2))
    );
}

#[tokio::test]
async fn a_brief_given_at_checkout_starts_the_clock_on_payment() {
    let (orders, api, _) = service();
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    api.approve("PP1");
    orders
        .returned(BUYER, started.order_id, now())
        .await
        .unwrap();
    let detail = orders.get(BUYER, started.order_id).await.unwrap();
    assert_eq!(detail.view.order.status, OrderStatus::InProgress);
    assert_eq!(
        detail.view.order.due_at,
        Some(now() + chrono::Duration::days(2))
    );
}

#[tokio::test]
async fn only_the_seller_puts_the_order_on_their_own_task_and_the_buyer_never_sees_it() {
    let (orders, api, _) = service();
    let unpaid = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    assert!(matches!(
        orders.link_task(SELLER, unpaid.order_id, "task-1").await,
        Err(OrderError::Refused(StepRefused::WrongStatus))
    ));
    api.approve("PP1");
    orders
        .returned(BUYER, unpaid.order_id, now())
        .await
        .unwrap();
    let id = unpaid.order_id;

    assert!(matches!(
        orders.link_task(BUYER, id, "task-1").await,
        Err(OrderError::Refused(StepRefused::WrongParty))
    ));
    assert!(matches!(
        orders.link_task(SELLER, id, "not-mine-task").await,
        Err(OrderError::Invalid(_))
    ));
    assert!(matches!(
        orders.link_task(SELLER, id, " ").await,
        Err(OrderError::Invalid(_))
    ));
    let detail = orders.link_task(SELLER, id, "task-1").await.unwrap();
    assert_eq!(detail.view.order.task_id.as_deref(), Some("task-1"));
    // Linking again to the same task is fine; another task is refused.
    assert!(orders.link_task(SELLER, id, "task-1").await.is_ok());
    assert!(matches!(
        orders.link_task(SELLER, id, "task-2").await,
        Err(OrderError::Conflict)
    ));
    // The task is the seller's: the buyer's view never carries its id.
    assert_eq!(
        orders.get(BUYER, id).await.unwrap().view.order.task_id,
        None
    );
    assert_eq!(orders.list(BUYER).await.unwrap()[0].order.task_id, None);
    assert_eq!(
        orders.list(SELLER).await.unwrap()[0]
            .order
            .task_id
            .as_deref(),
        Some("task-1")
    );
}

/// A paid order waiting on its requirements, paid at `now()`.
async fn waiting_order(orders: &Service, api: &FakeApi) -> Uuid {
    let started = orders
        .checkout(BUYER, &request_without_brief(), ORIGIN, now())
        .await
        .unwrap();
    api.approve("PP1");
    assert_eq!(
        orders
            .returned(BUYER, started.order_id, now())
            .await
            .unwrap(),
        OrderStatus::AwaitingRequirements
    );
    started.order_id
}

/// Must not break: only that order's seller can remind, a second press
/// never sends twice, and nobody is reminded about someone else's order.
#[tokio::test]
async fn only_the_orders_seller_reminds_once_and_only_its_buyer_hears() {
    let (orders, api, _) = service();
    let notifier = std::sync::Arc::new(FakeNotifier::default());
    let id = waiting_order(&orders, &api).await;

    // The buyer and a stranger cannot remind.
    assert!(matches!(
        orders
            .remind_requirements(&notifier, BUYER, id, now())
            .await,
        Err(OrderError::Refused(StepRefused::WrongParty))
    ));
    assert!(matches!(
        orders
            .remind_requirements(&notifier, STRANGER, id, now())
            .await,
        Err(OrderError::NotFound)
    ));
    assert!(notifier.sent.lock().unwrap().is_empty());

    let later = now() + chrono::Duration::hours(2);
    let detail = orders
        .remind_requirements(&notifier, SELLER, id, later)
        .await
        .unwrap();
    assert_eq!(detail.view.order.requirements_reminded_at, Some(later));
    assert_eq!(
        detail.view.order.status,
        OrderStatus::AwaitingRequirements,
        "a reminder never starts the clock"
    );
    // A second press sends nothing and still shows "Reminder sent".
    let again = orders
        .remind_requirements(&notifier, SELLER, id, later + chrono::Duration::minutes(1))
        .await
        .unwrap();
    assert_eq!(again.view.order.requirements_reminded_at, Some(later));

    let sent = notifier.sent.lock().unwrap().clone();
    assert_eq!(sent.len(), 1, "one reminder, however many presses");
    assert_eq!(sent[0].recipient_user_id, BUYER, "only this order's buyer");
    assert_eq!(sent[0].order_id, id);
    assert_eq!(sent[0].path, format!("/app/orders/{id}"));
    assert_eq!(sent[0].copy.title, "Requirements reminder");
    // On the order's timeline, from the seller.
    assert!(
        detail
            .messages
            .iter()
            .any(|message| message.author_role == Author::Seller
                && message.body == "Please send your requirements so I can start this order.")
    );
}

#[tokio::test]
async fn concurrent_reminders_send_once() {
    let (orders, api, _) = service();
    let notifier = std::sync::Arc::new(FakeNotifier::default());
    let id = waiting_order(&orders, &api).await;
    let presses = (0..8).map(|_| orders.remind_requirements(&notifier, SELLER, id, now()));
    for result in futures::future::join_all(presses).await {
        result.unwrap();
    }
    assert_eq!(notifier.sent.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn no_reminder_once_work_has_started() {
    let (orders, api, _) = service();
    let notifier = std::sync::Arc::new(FakeNotifier::default());
    let id = waiting_order(&orders, &api).await;
    orders
        .submit_requirements(BUYER, id, "Script", now())
        .await
        .unwrap();
    assert!(matches!(
        orders
            .remind_requirements(&notifier, SELLER, id, now())
            .await,
        Err(OrderError::Refused(StepRefused::WrongStatus))
    ));
    assert!(notifier.sent.lock().unwrap().is_empty());
}

#[tokio::test]
async fn the_seller_skips_the_brief_and_the_clock_starts() {
    let (orders, api, _) = service();
    let id = waiting_order(&orders, &api).await;
    assert!(matches!(
        orders.skip_requirements(BUYER, id, now()).await,
        Err(OrderError::Refused(StepRefused::WrongParty))
    ));
    let later = now() + chrono::Duration::hours(5);
    let detail = orders.skip_requirements(SELLER, id, later).await.unwrap();
    assert_eq!(detail.view.order.status, OrderStatus::InProgress);
    assert_eq!(detail.view.order.requirements_skipped_at, Some(later));
    assert_eq!(
        detail.view.order.due_at,
        Some(later + chrono::Duration::days(2))
    );
    assert!(matches!(
        orders.skip_requirements(SELLER, id, later).await,
        Err(OrderError::Refused(StepRefused::WrongStatus))
    ));
}

#[tokio::test]
async fn the_sweep_sends_each_step_once_and_stops_when_the_brief_arrives() {
    let (orders, api, _) = service();
    let notifier = std::sync::Arc::new(FakeNotifier::default());
    let id = waiting_order(&orders, &api).await;
    let at = |hours: i64| now() + chrono::Duration::hours(hours);

    // Nothing before a day.
    assert_eq!(
        orders
            .brief_reminder_sweep(&notifier, at(23), false)
            .await
            .unwrap()
            .buyer_reminders,
        vec![]
    );
    // Day 1, once however often the sweep runs.
    for _ in 0..3 {
        orders
            .brief_reminder_sweep(&notifier, at(25), false)
            .await
            .unwrap();
    }
    // Day 3: the buyer's second step and the seller's one alert.
    orders
        .brief_reminder_sweep(&notifier, at(73), false)
        .await
        .unwrap();
    orders
        .brief_reminder_sweep(&notifier, at(80), false)
        .await
        .unwrap();
    let sent = notifier.sent.lock().unwrap().clone();
    let summary: Vec<(&str, &str)> = sent
        .iter()
        .map(|notice| {
            (
                notice.recipient_user_id.as_str(),
                notice.copy.title.as_str(),
            )
        })
        .collect();
    assert_eq!(
        summary,
        vec![
            (BUYER, "Send your brief for Spokesperson video"),
            (
                BUYER,
                "Your order is waiting for your brief: Spokesperson video"
            ),
            (
                SELLER,
                "No brief after 3 days: Spokesperson video · Basic · $150.00"
            ),
        ]
    );
    // The brief arrives: no 7-day reminder.
    orders
        .submit_requirements(BUYER, id, "Script", at(100))
        .await
        .unwrap();
    orders
        .brief_reminder_sweep(&notifier, at(24 * 7 + 1), false)
        .await
        .unwrap();
    assert_eq!(notifier.sent.lock().unwrap().len(), 3);
}

#[tokio::test]
async fn a_late_first_sweep_sends_only_the_latest_step_and_old_orders_nothing() {
    let (orders, api, _) = service();
    let notifier = std::sync::Arc::new(FakeNotifier::default());
    waiting_order(&orders, &api).await;
    let at = |hours: i64| now() + chrono::Duration::hours(hours);
    orders
        .brief_reminder_sweep(&notifier, at(24 * 7 + 2), false)
        .await
        .unwrap();
    let titles: Vec<String> = notifier
        .sent
        .lock()
        .unwrap()
        .iter()
        .map(|n| n.copy.title.clone())
        .collect();
    assert_eq!(
        titles,
        vec![
            "Still waiting for your brief: Spokesperson video".to_owned(),
            "No brief after 3 days: Spokesperson video · Basic · $150.00".to_owned(),
        ],
        "no burst of the 24h and 72h steps"
    );

    let (orders, api, _) = service();
    let notifier = std::sync::Arc::new(FakeNotifier::default());
    waiting_order(&orders, &api).await;
    orders
        .brief_reminder_sweep(&notifier, at(24 * 9 + 1), false)
        .await
        .unwrap();
    assert!(
        notifier.sent.lock().unwrap().is_empty(),
        "nothing after 9 days"
    );
}

#[tokio::test]
async fn the_fourteen_day_cancel_runs_only_when_switched_on() {
    let (orders, api, _) = service();
    let notifier = std::sync::Arc::new(FakeNotifier::default());
    let id = waiting_order(&orders, &api).await;
    let day15 = now() + chrono::Duration::days(15);
    let off = orders
        .brief_reminder_sweep(&notifier, day15, false)
        .await
        .unwrap();
    assert!(off.canceled.is_empty());
    assert_eq!(
        orders.get(BUYER, id).await.unwrap().view.order.status,
        OrderStatus::AwaitingRequirements,
        "off by default: a paid order is never canceled"
    );
    let on = orders
        .brief_reminder_sweep(&notifier, day15, true)
        .await
        .unwrap();
    assert_eq!(on.canceled, vec![id]);
    assert_eq!(
        orders.get(BUYER, id).await.unwrap().view.order.status,
        OrderStatus::Canceled
    );
}

/// A paid order with its brief, delivered at `delivered`.
async fn delivered_order(
    orders: &Service,
    api: &std::sync::Arc<FakeApi>,
    delivered: DateTime<Utc>,
) -> Uuid {
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    api.approve("PP1");
    orders
        .returned(BUYER, started.order_id, now())
        .await
        .unwrap();
    let file = DeliveryFile {
        kind: FileKind::Document,
        ref_id: "doc-1".into(),
        name: "cut.mp4".into(),
        linked: false,
    };
    orders
        .deliver(SELLER, started.order_id, "First cut", vec![file], delivered)
        .await
        .unwrap();
    started.order_id
}

#[tokio::test]
async fn a_delivery_left_alone_completes_after_the_window_once_with_one_reminder() {
    use crate::domain::marketplace_orders::SweepMode;
    let (orders, api, store) = service();
    let notifier = std::sync::Arc::new(FakeNotifier::default());
    let delivered = now();
    let id = delivered_order(&orders, &api, delivered).await;
    let window = chrono::Duration::days(3);
    let at = |hours: i64| delivered + chrono::Duration::hours(hours);

    // Off: nothing at all, even long after the window.
    let off = orders
        .review_sweep(&notifier, at(100), window, SweepMode::Off)
        .await
        .unwrap();
    assert_eq!(off, ReviewSweepReport::default());
    // Dry run: reports, writes and sends nothing.
    let dry = orders
        .review_sweep(&notifier, at(73), window, SweepMode::DryRun)
        .await
        .unwrap();
    assert_eq!(dry.completed, vec![id]);
    assert!(notifier.sent.lock().unwrap().is_empty());
    assert_eq!(
        store.orders.lock().unwrap()[&id].status,
        OrderStatus::Delivered
    );

    // 47 hours in: no reminder yet. 49 hours in: one, however often it runs.
    orders
        .review_sweep(&notifier, at(47), window, SweepMode::On)
        .await
        .unwrap();
    assert!(notifier.sent.lock().unwrap().is_empty());
    for _ in 0..3 {
        orders
            .review_sweep(&notifier, at(49), window, SweepMode::On)
            .await
            .unwrap();
    }
    {
        let sent = notifier.sent.lock().unwrap();
        assert_eq!(sent.len(), 1);
        assert_eq!(sent[0].recipient_user_id, BUYER);
        assert_eq!(sent[0].copy.title, "Completes automatically tomorrow");
    }

    // The window ends: completed once, both sides told once.
    for _ in 0..3 {
        orders
            .review_sweep(&notifier, at(73), window, SweepMode::On)
            .await
            .unwrap();
    }
    let order = store.orders.lock().unwrap()[&id].clone();
    assert_eq!(order.status, OrderStatus::Complete);
    assert_eq!(order.auto_completed_at, Some(at(73)));
    let sent = notifier.sent.lock().unwrap().clone();
    let completed: Vec<&str> = sent[1..]
        .iter()
        .map(|notice| notice.recipient_user_id.as_str())
        .collect();
    assert_eq!(completed, vec![BUYER, SELLER]);
    assert!(
        sent[1..]
            .iter()
            .all(|notice| notice.copy.title == "Delivery completed automatically")
    );
}

#[tokio::test]
async fn a_new_delivery_or_revision_restarts_the_window_and_old_ones_complete_quietly() {
    use crate::domain::marketplace_orders::SweepMode;
    let (orders, api, store) = service();
    let notifier = std::sync::Arc::new(FakeNotifier::default());
    let window = chrono::Duration::days(3);
    let id = delivered_order(&orders, &api, now()).await;
    // The buyer asks for a revision: nothing completes.
    orders
        .request_revision(BUYER, id, "Shorter", now() + chrono::Duration::hours(1))
        .await
        .unwrap();
    orders
        .review_sweep(
            &notifier,
            now() + chrono::Duration::days(10),
            window,
            SweepMode::On,
        )
        .await
        .unwrap();
    assert_eq!(
        store.orders.lock().unwrap()[&id].status,
        OrderStatus::InRevision
    );
    // Redelivered on day 10; a sweep on day 15 finds a window that ended a
    // day and more before: completed without notices.
    let file = DeliveryFile {
        kind: FileKind::Document,
        ref_id: "doc-1".into(),
        name: "cut.mp4".into(),
        linked: false,
    };
    let redelivered = now() + chrono::Duration::days(10);
    orders
        .deliver(SELLER, id, "Second cut", vec![file], redelivered)
        .await
        .unwrap();
    let report = orders
        .review_sweep(
            &notifier,
            redelivered + chrono::Duration::days(5),
            window,
            SweepMode::On,
        )
        .await
        .unwrap();
    assert_eq!(report.completed_quietly, vec![id]);
    assert!(notifier.sent.lock().unwrap().is_empty());
    assert_eq!(
        store.orders.lock().unwrap()[&id].status,
        OrderStatus::Complete
    );
}

#[tokio::test]
async fn the_completion_countdown_shows_only_while_automatic_completion_is_on() {
    use crate::domain::marketplace_orders::SweepMode;
    let (orders, api, store) = service();
    let id = delivered_order(&orders, &api, now()).await;
    assert_eq!(
        orders.get(BUYER, id).await.unwrap().view.review_due_at,
        None
    );
    let on = MarketplaceOrders::new(api.clone(), store.clone())
        .with_review(chrono::Duration::days(3), SweepMode::On);
    assert_eq!(
        on.get(BUYER, id).await.unwrap().view.review_due_at,
        Some(now() + chrono::Duration::days(3))
    );
}

/// A paid order with its brief: in progress, due two days after `now()`.
async fn started_order(orders: &Service, api: &std::sync::Arc<FakeApi>) -> Uuid {
    let started = orders
        .checkout(BUYER, &request(0), ORIGIN, now())
        .await
        .unwrap();
    api.approve("PP1");
    orders
        .returned(BUYER, started.order_id, now())
        .await
        .unwrap();
    started.order_id
}

#[tokio::test]
async fn more_time_is_asked_by_the_seller_and_answered_once_by_the_buyer() {
    let (orders, api, store) = service();
    let notifier = std::sync::Arc::new(FakeNotifier::default());
    let id = started_order(&orders, &api).await;
    let due = store.orders.lock().unwrap()[&id].due_at.unwrap();
    let later = due + chrono::Duration::days(2);
    // The buyer cannot ask; an earlier date is refused.
    assert!(matches!(
        orders
            .request_extension(&notifier, BUYER, id, later, "", now())
            .await,
        Err(OrderError::Refused(StepRefused::WrongParty))
    ));
    assert!(matches!(
        orders
            .request_extension(&notifier, SELLER, id, due, "", now())
            .await,
        Err(OrderError::Invalid(_))
    ));
    let detail = orders
        .request_extension(&notifier, SELLER, id, later, "Reshoot needed", now())
        .await
        .unwrap();
    assert!(!detail.view.actions.contains(&Action::RequestExtension));
    assert_eq!(detail.view.order.extension_due_at, Some(later));
    // One pending at a time.
    assert!(
        orders
            .request_extension(&notifier, SELLER, id, later, "", now())
            .await
            .is_err()
    );
    {
        let sent = notifier.sent.lock().unwrap();
        assert_eq!(sent.len(), 1);
        assert_eq!(sent[0].recipient_user_id, BUYER);
        assert_eq!(sent[0].copy.title, "The seller asked for more time");
        assert!(sent[0].copy.body.contains("Reason: Reshoot needed"));
    }
    // The buyer sees Accept/Decline; the seller cannot answer their own.
    let buyer = orders.get(BUYER, id).await.unwrap();
    assert!(buyer.view.actions.contains(&Action::DecideExtension));
    assert!(matches!(
        orders
            .decide_extension(&notifier, SELLER, id, true, now())
            .await,
        Err(OrderError::Refused(StepRefused::WrongParty))
    ));
    let accepted = orders
        .decide_extension(&notifier, BUYER, id, true, now())
        .await
        .unwrap();
    assert_eq!(accepted.view.order.due_at, Some(later));
    assert_eq!(accepted.view.order.extension_requested_at, None);
    assert_eq!(accepted.extensions.len(), 1);
    // A second answer finds nothing pending.
    assert!(matches!(
        orders
            .decide_extension(&notifier, BUYER, id, false, now())
            .await,
        Err(OrderError::Refused(StepRefused::WrongStatus) | OrderError::Conflict)
    ));
    // Accepting sends no notice (legacy).
    assert_eq!(notifier.sent.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn a_declined_request_keeps_the_date_and_tells_the_seller() {
    let (orders, api, store) = service();
    let notifier = std::sync::Arc::new(FakeNotifier::default());
    let id = started_order(&orders, &api).await;
    let due = store.orders.lock().unwrap()[&id].due_at.unwrap();
    orders
        .request_extension(
            &notifier,
            SELLER,
            id,
            due + chrono::Duration::days(1),
            "",
            now(),
        )
        .await
        .unwrap();
    let declined = orders
        .decide_extension(&notifier, BUYER, id, false, now())
        .await
        .unwrap();
    assert_eq!(declined.view.order.due_at, Some(due));
    let sent = notifier.sent.lock().unwrap();
    assert_eq!(sent.last().unwrap().recipient_user_id, SELLER);
    assert_eq!(
        sent.last().unwrap().copy.title,
        "The buyer declined the new delivery date"
    );
}

#[tokio::test]
async fn no_answer_in_48_hours_accepts_once_and_a_dry_run_changes_nothing() {
    use crate::domain::marketplace_orders::{ExtensionOutcome, SweepMode};
    let (orders, api, store) = service();
    let notifier = std::sync::Arc::new(FakeNotifier::default());
    let id = started_order(&orders, &api).await;
    let due = store.orders.lock().unwrap()[&id].due_at.unwrap();
    let later = due + chrono::Duration::days(3);
    orders
        .request_extension(&notifier, SELLER, id, later, "", now())
        .await
        .unwrap();
    let early = now() + chrono::Duration::hours(47);
    assert!(
        orders
            .extension_sweep(early, SweepMode::On)
            .await
            .unwrap()
            .is_empty()
    );
    let lapsed = now() + chrono::Duration::hours(48);
    assert_eq!(
        orders
            .extension_sweep(lapsed, SweepMode::DryRun)
            .await
            .unwrap(),
        vec![id]
    );
    assert_eq!(store.orders.lock().unwrap()[&id].due_at, Some(due));
    assert_eq!(
        orders.extension_sweep(lapsed, SweepMode::On).await.unwrap(),
        vec![id]
    );
    assert!(
        orders
            .extension_sweep(lapsed, SweepMode::On)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(store.orders.lock().unwrap()[&id].due_at, Some(later));
    let detail = orders.get(BUYER, id).await.unwrap();
    assert_eq!(
        detail.extensions[0].outcome,
        Some(ExtensionOutcome::AutoAccepted)
    );
}
