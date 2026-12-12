//! Marketplace orders paid once through PayPal Orders: checkout, capture on
//! the buyer's return or PayPal's webhook, and the order's thread (messages,
//! deliveries, revisions).
//!
//! PayPal is the source of truth for payment: a return URL or a webhook only
//! names an order; PayPal's order is read (and captured when approved) and the
//! order is marked paid only by [`paid_capture`]. The mark is one conditional
//! write (`awaiting_payment` -> `in_progress`), so repeats never pay twice,
//! and the capture call carries the order id as its idempotency key, so PayPal
//! never captures twice either.

use std::future::Future;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

use crate::domain::marketplace_orders::{
    self, Action, Expected, NotPaid, OrderState, OrderStatus, Package, PayPalOrderFacts,
    PayPalOrderStatus, PriceError, Role, StepRefused,
};
use crate::service::paypal_billing::WebhookSignature;

#[cfg(test)]
mod test;

/// Longest brief, message, delivery note or revision note.
pub const MAX_TEXT: usize = 20_000;
/// Most files one delivery hands over.
pub const MAX_DELIVERY_FILES: usize = 50;

/// A checkout order to create at PayPal.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewPayPalOrder {
    /// Our order id; PayPal echoes it as `custom_id` and `reference_id`.
    pub order_id: Uuid,
    /// What the buyer sees on PayPal.
    pub description: String,
    /// Price in cents.
    pub amount_cents: i64,
    /// ISO currency.
    pub currency: String,
    /// Where PayPal returns the buyer after approval.
    pub return_url: String,
    /// Where PayPal returns the buyer after cancelling.
    pub cancel_url: String,
}

/// A created PayPal order and the page where the buyer approves it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreatedPayPalOrder {
    /// PayPal's order id.
    pub id: String,
    /// PayPal's approval page.
    pub approve_url: String,
}

/// PayPal's Orders API.
pub trait PayPalOrdersApi: Send + Sync + 'static {
    /// Adapter error retaining the original failure.
    type Error: std::error::Error + Send + Sync + 'static;

    /// Create a one-time CAPTURE order (`PayPal-Request-Id` = our order id).
    fn create_order(
        &self,
        request: &NewPayPalOrder,
    ) -> impl Future<Output = Result<CreatedPayPalOrder, Self::Error>> + Send;
    /// Read an order; `None` when PayPal has no such order.
    fn order(
        &self,
        id: &str,
    ) -> impl Future<Output = Result<Option<PayPalOrderFacts>, Self::Error>> + Send;
    /// Capture an approved order. `request_id` makes repeats one capture; an
    /// order captured already is read back instead.
    fn capture(
        &self,
        id: &str,
        request_id: &str,
    ) -> impl Future<Output = Result<PayPalOrderFacts, Self::Error>> + Send;
    /// Whether PayPal signed this webhook body for our webhook.
    fn verify_webhook(
        &self,
        signature: &WebhookSignature,
        body: &str,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
}

/// A listing offered for sale.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Listing {
    /// The store.
    pub store_slug: String,
    /// The listing.
    pub listing_slug: String,
    /// Its title.
    pub title: String,
    /// The seller's `"User"` id.
    pub seller_user_id: String,
    /// The seller's shown name.
    pub seller_name: String,
    /// ISO currency of every package.
    pub currency: String,
    /// Packages.
    pub packages: Vec<Package>,
}

/// An order as stored.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Order {
    /// Id.
    pub id: Uuid,
    /// Store slug.
    pub store_slug: String,
    /// Listing slug.
    pub listing_slug: String,
    /// Listing title.
    pub title: String,
    /// Package key.
    pub package_key: String,
    /// Package title.
    pub package_title: String,
    /// Words priced, if the package prices words.
    pub words: Option<i32>,
    /// Price in cents.
    pub amount_cents: i64,
    /// ISO currency.
    pub currency: String,
    /// Buyer's `"User"` id; `None` for an imported order whose buyer has no
    /// V2 account (matched by email instead).
    #[serde(skip)]
    pub buyer_user_id: Option<String>,
    /// Buyer's email, for imported orders.
    #[serde(skip)]
    pub buyer_email: Option<String>,
    /// Buyer's shown name.
    pub buyer_name: String,
    /// Seller's `"User"` id.
    #[serde(skip)]
    pub seller_user_id: Option<String>,
    /// Seller's shown name.
    pub seller_name: String,
    /// The buyer's brief.
    pub brief: String,
    /// Where it is.
    pub status: OrderStatus,
    /// Delivery days of the package.
    pub delivery_days: i32,
    /// Revisions included.
    pub revisions_allowed: i32,
    /// Revisions asked for.
    pub revisions_used: i32,
    /// PayPal's order id.
    #[serde(skip)]
    pub paypal_order_id: Option<String>,
    /// Due date, set on payment.
    pub due_at: Option<DateTime<Utc>>,
    /// When it was paid.
    pub paid_at: Option<DateTime<Utc>>,
    /// Created.
    pub created_at: DateTime<Utc>,
}

impl Order {
    fn state(&self) -> OrderState {
        OrderState {
            status: self.status,
            revisions_allowed: self.revisions_allowed,
            revisions_used: self.revisions_used,
        }
    }

    /// Which side `caller` is on, if any. A buyer is the stored account, or
    /// (imported orders with no account yet) the account with the order's email.
    pub fn role(&self, caller: &str, caller_email: Option<&str>) -> Option<Role> {
        if self.seller_user_id.as_deref() == Some(caller) {
            return Some(Role::Seller);
        }
        match (&self.buyer_user_id, &self.buyer_email, caller_email) {
            (Some(buyer), _, _) if buyer == caller => Some(Role::Buyer),
            (None, Some(email), Some(mine)) if email.eq_ignore_ascii_case(mine) => {
                Some(Role::Buyer)
            }
            _ => None,
        }
    }
}

/// A message in an order's thread.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    /// Id.
    pub id: Uuid,
    /// Who wrote it.
    pub author_role: Role,
    /// Shown name.
    pub author_name: String,
    /// Text.
    pub body: String,
    /// When.
    pub created_at: DateTime<Utc>,
}

/// Where a delivered file lives in V2 Assets.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FileKind {
    /// A V2 document (uploaded in V2).
    Document,
    /// A file linked from the old site (opened through its linked-file URL).
    QuewdFile,
}

/// A delivered file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeliveryFile {
    /// Where it lives.
    pub kind: FileKind,
    /// Document id, or the old site's file id.
    pub ref_id: String,
    /// File name.
    pub name: String,
    /// Whether V2 Assets holds a link for it (imported files only).
    #[serde(default)]
    pub linked: bool,
}

/// One delivery.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Delivery {
    /// Id.
    pub id: Uuid,
    /// 1, 2, ...
    pub sequence: i32,
    /// The seller's note.
    pub message: String,
    /// Files.
    pub files: Vec<DeliveryFile>,
    /// When.
    pub created_at: DateTime<Utc>,
}

/// One revision request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Revision {
    /// Id.
    pub id: Uuid,
    /// What the buyer asked for.
    pub note: String,
    /// When.
    pub created_at: DateTime<Utc>,
}

/// An order's thread.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Thread {
    /// Messages, oldest first.
    pub messages: Vec<Message>,
    /// Deliveries, oldest first.
    pub deliveries: Vec<Delivery>,
    /// Revision requests, oldest first.
    pub revisions: Vec<Revision>,
}

/// Storage of listings and orders.
pub trait OrderStore: Send + Sync + 'static {
    /// Adapter error retaining the original failure.
    type Error: std::error::Error + Send + Sync + 'static;

    /// An active listing.
    fn listing(
        &self,
        store_slug: &str,
        listing_slug: &str,
    ) -> impl Future<Output = Result<Option<Listing>, Self::Error>> + Send;
    /// An account's email and shown name.
    fn person(
        &self,
        user_id: &str,
    ) -> impl Future<Output = Result<Option<(String, String)>, Self::Error>> + Send;
    /// Store a new order awaiting payment.
    fn insert(&self, order: &Order) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// Remember the PayPal order created for an order.
    fn set_paypal_order(
        &self,
        id: Uuid,
        paypal_order_id: &str,
    ) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// One order.
    fn order(&self, id: Uuid) -> impl Future<Output = Result<Option<Order>, Self::Error>> + Send;
    /// The order a PayPal order was created for.
    fn by_paypal_order(
        &self,
        paypal_order_id: &str,
    ) -> impl Future<Output = Result<Option<Order>, Self::Error>> + Send;
    /// Mark paid, once: from `awaiting_payment`, or from `canceled` when a
    /// cancel raced a capture PayPal completed (the money wins). `false`
    /// when it was already paid.
    fn mark_paid(
        &self,
        id: Uuid,
        capture_id: &str,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// Orders where the account is buyer or seller (or the buyer's email for
    /// imported orders), newest first.
    fn for_person(
        &self,
        user_id: &str,
        email: Option<&str>,
    ) -> impl Future<Output = Result<Vec<Order>, Self::Error>> + Send;
    /// The thread of an order.
    fn thread(&self, id: Uuid) -> impl Future<Output = Result<Thread, Self::Error>> + Send;
    /// Add a message.
    fn add_message(
        &self,
        id: Uuid,
        author_user_id: &str,
        message: &Message,
    ) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// Add a delivery and move the order `from` -> delivered; `false` (and
    /// nothing written) when the order is no longer in `from`.
    fn deliver(
        &self,
        id: Uuid,
        from: OrderStatus,
        by_user_id: &str,
        delivery: &Delivery,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// Add a revision request, count it and move delivered -> in_revision,
    /// only while revisions are left; `false` (nothing written) otherwise.
    fn request_revision(
        &self,
        id: Uuid,
        by_user_id: &str,
        revision: &Revision,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// Move `from` -> `to`; `false` when the order is no longer in `from`.
    fn set_status(
        &self,
        id: Uuid,
        from: OrderStatus,
        to: OrderStatus,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
}

/// An order failure.
#[derive(Debug, Error)]
pub enum OrderError {
    /// No such listing, package or order (or not the caller's).
    #[error("Not found")]
    NotFound,
    /// The request is not valid.
    #[error("{0}")]
    Invalid(&'static str),
    /// The step is not allowed now.
    #[error(transparent)]
    Refused(#[from] StepRefused),
    /// The order changed meanwhile; reload.
    #[error("The order changed; reload it")]
    Conflict,
    /// The webhook signature did not verify.
    #[error("invalid paypal webhook signature")]
    InvalidSignature,
    /// PayPal failed or answered something unusable.
    #[error("PayPal request failed")]
    Upstream(#[source] anyhow::Error),
    /// Storage failed.
    #[error("Internal server error")]
    Internal(#[source] anyhow::Error),
}

fn upstream(error: impl std::error::Error + Send + Sync + 'static) -> OrderError {
    OrderError::Upstream(anyhow::Error::new(error))
}

fn internal(error: impl std::error::Error + Send + Sync + 'static) -> OrderError {
    OrderError::Internal(anyhow::Error::new(error))
}

/// What the buyer asks to buy.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckoutRequest {
    /// Store slug.
    pub store_slug: String,
    /// Listing slug.
    pub listing_slug: String,
    /// Package key.
    pub package_key: String,
    /// Script words (for packages priced by words).
    #[serde(default)]
    pub words: Option<u32>,
    /// What the buyer wants.
    #[serde(default)]
    pub brief: String,
}

/// What settling an order with PayPal found.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Settled {
    /// The order's status afterwards.
    status: OrderStatus,
    /// PayPal holds or took the buyer's money.
    money_taken: bool,
    /// PayPal's approval page while the order is unpaid.
    approve_url: Option<String>,
}

/// A started checkout.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckoutStarted {
    /// Our order.
    pub order_id: Uuid,
    /// PayPal's approval page.
    pub approve_url: String,
}

/// An order with the caller's side and steps.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderView {
    /// The order.
    #[serde(flatten)]
    pub order: Order,
    /// The caller's side.
    pub role: Role,
    /// Steps the caller may take now.
    pub actions: Vec<Action>,
}

/// An order with its thread.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderDetail {
    /// The order and the caller's steps.
    #[serde(flatten)]
    pub view: OrderView,
    /// Messages.
    pub messages: Vec<Message>,
    /// Deliveries.
    pub deliveries: Vec<Delivery>,
    /// Revision requests.
    pub revisions: Vec<Revision>,
}

/// The PayPal webhook events about one-time orders.
#[derive(Debug, Deserialize)]
struct WebhookEvent {
    event_type: String,
    resource: serde_json::Value,
}

impl WebhookEvent {
    /// The PayPal order id the event is about.
    fn paypal_order_id(&self) -> Option<String> {
        let resource = &self.resource;
        let id = if self.event_type.starts_with("CHECKOUT.ORDER.") {
            resource.get("id")
        } else {
            resource
                .get("supplementary_data")
                .and_then(|data| data.get("related_ids"))
                .and_then(|ids| ids.get("order_id"))
        };
        id.and_then(serde_json::Value::as_str).map(str::to_owned)
    }
}

/// Whether a PayPal webhook event is about a one-time order (rather than a
/// subscription): those go to [`MarketplaceOrders::webhook`].
pub fn is_order_event(body: &str) -> bool {
    serde_json::from_str::<WebhookEvent>(body).is_ok_and(|event| {
        event.event_type.starts_with("CHECKOUT.ORDER.")
            || event.event_type.starts_with("PAYMENT.CAPTURE.")
    })
}

fn bounded(text: &str, what: &'static str) -> Result<String, OrderError> {
    let text = text.trim();
    if text.chars().count() > MAX_TEXT {
        return Err(OrderError::Invalid(what));
    }
    Ok(text.to_owned())
}

/// Checkout and orders over PayPal and the store.
pub struct MarketplaceOrders<A, S> {
    api: A,
    store: S,
}

impl<A: PayPalOrdersApi, S: OrderStore> MarketplaceOrders<A, S> {
    /// The service.
    pub fn new(api: A, store: S) -> Self {
        Self { api, store }
    }

    /// Price the package on the server, store the order and create its PayPal
    /// order. `app_origin` is this app's origin (already checked by the caller).
    #[tracing::instrument(name = "orders.checkout", skip_all, fields(order_id = tracing::field::Empty), err)]
    pub async fn checkout(
        &self,
        buyer: &str,
        request: &CheckoutRequest,
        app_origin: &str,
        now: DateTime<Utc>,
    ) -> Result<CheckoutStarted, OrderError> {
        let listing = self
            .store
            .listing(&request.store_slug, &request.listing_slug)
            .await
            .map_err(internal)?
            .ok_or(OrderError::NotFound)?;
        if listing.seller_user_id == buyer {
            return Err(OrderError::Invalid("You can't order your own listing"));
        }
        let package = listing
            .packages
            .iter()
            .find(|package| package.key == request.package_key)
            .ok_or(OrderError::NotFound)?;
        let words = request.words.unwrap_or(0);
        let amount_cents = marketplace_orders::price_cents(package, words).map_err(|error| {
            OrderError::Invalid(match error {
                PriceError::NoPrice => "This package has no price",
                PriceError::TooManyWords => "Too many words",
            })
        })?;
        let brief = bounded(&request.brief, "The brief is too long")?;
        let (email, name) = self
            .store
            .person(buyer)
            .await
            .map_err(internal)?
            .ok_or(OrderError::NotFound)?;
        let order = Order {
            id: Uuid::now_v7(),
            store_slug: listing.store_slug.clone(),
            listing_slug: listing.listing_slug.clone(),
            title: listing.title.clone(),
            package_key: package.key.clone(),
            package_title: package.title.clone(),
            words: package
                .word_pricing
                .map(|_| i32::try_from(words).unwrap_or(i32::MAX)),
            amount_cents,
            currency: listing.currency.clone(),
            buyer_user_id: Some(buyer.to_owned()),
            buyer_email: Some(email),
            buyer_name: name,
            seller_user_id: Some(listing.seller_user_id.clone()),
            seller_name: listing.seller_name.clone(),
            brief,
            status: OrderStatus::AwaitingPayment,
            delivery_days: package.delivery_days,
            revisions_allowed: package.revision_count.max(0),
            revisions_used: 0,
            paypal_order_id: None,
            due_at: None,
            paid_at: None,
            created_at: now,
        };
        tracing::Span::current().record("order_id", tracing::field::display(order.id));
        self.store.insert(&order).await.map_err(internal)?;
        let page = format!("{}/app/orders/{}", app_origin.trim_end_matches('/'), order.id);
        let created = self
            .api
            .create_order(&NewPayPalOrder {
                order_id: order.id,
                description: format!("{} — {}", listing.title, package.title)
                    .chars()
                    .take(127)
                    .collect(),
                amount_cents,
                currency: order.currency.clone(),
                return_url: format!("{page}?paypal=return"),
                cancel_url: format!("{page}?paypal=cancel"),
            })
            .await;
        let created = match created {
            Ok(created) => created,
            Err(error) => {
                // No PayPal order exists: close ours so it never waits for a
                // payment that cannot come.
                self.store
                    .set_status(order.id, OrderStatus::AwaitingPayment, OrderStatus::Canceled, now)
                    .await
                    .map_err(internal)?;
                return Err(upstream(error));
            }
        };
        self.store
            .set_paypal_order(order.id, &created.id)
            .await
            .map_err(internal)?;
        Ok(CheckoutStarted {
            order_id: order.id,
            approve_url: created.approve_url,
        })
    }

    /// Read the order's PayPal order, capture it when approved, and mark the
    /// order paid when the capture proves it.
    async fn settle(&self, order: &Order, now: DateTime<Utc>) -> Result<Settled, OrderError> {
        let unchanged = Settled {
            status: order.status,
            money_taken: false,
            approve_url: None,
        };
        if order.status != OrderStatus::AwaitingPayment {
            return Ok(unchanged);
        }
        let Some(paypal_order_id) = order.paypal_order_id.as_deref() else {
            return Ok(unchanged);
        };
        let Some(mut facts) = self.api.order(paypal_order_id).await.map_err(upstream)? else {
            return Ok(unchanged);
        };
        if facts.status == PayPalOrderStatus::Approved {
            facts = self
                .api
                .capture(paypal_order_id, &order.id.to_string())
                .await
                .map_err(upstream)?;
        }
        let order_id = order.id.to_string();
        let expected = Expected {
            order_id: &order_id,
            paypal_order_id,
            amount_cents: order.amount_cents,
            currency: &order.currency,
        };
        let money_taken = facts.money_taken();
        match marketplace_orders::paid_capture(&expected, &facts) {
            Ok(capture) => {
                if self
                    .store
                    .mark_paid(order.id, &capture.id, now)
                    .await
                    .map_err(internal)?
                {
                    tracing::info!(order_id = %order.id, "marketplace order paid");
                }
                // Paid now, or by a racing return or webhook: report what
                // the order really is.
                let status = self
                    .store
                    .order(order.id)
                    .await
                    .map_err(internal)?
                    .map_or(OrderStatus::InProgress, |stored| stored.status);
                Ok(Settled {
                    status,
                    money_taken,
                    approve_url: None,
                })
            }
            Err(NotPaid::NotCaptured) => Ok(Settled {
                status: order.status,
                money_taken,
                approve_url: facts.approve_url.clone(),
            }),
            Err(refusal) => {
                tracing::error!(order_id = %order.id, refusal = %refusal, "paypal order does not match the stored order; not marked paid");
                Err(OrderError::Invalid("PayPal's payment does not match this order"))
            }
        }
    }

    /// The buyer is back from PayPal: settle the order now rather than wait
    /// for the webhook.
    #[tracing::instrument(name = "orders.return", skip_all, fields(order_id = %id), err)]
    pub async fn returned(
        &self,
        caller: &str,
        id: Uuid,
        now: DateTime<Utc>,
    ) -> Result<OrderStatus, OrderError> {
        let (order, role) = self.mine(caller, id).await?;
        marketplace_orders::step(order.state(), role, Action::Pay)
            .map(|_| ())
            .or_else(|refused| match refused {
                // Already paid (the webhook got there first): nothing to do.
                StepRefused::WrongStatus => Ok(()),
                other => Err(other),
            })?;
        Ok(self.settle(&order, now).await?.status)
    }

    /// PayPal's approval page for an unpaid order, so the buyer can finish
    /// paying later. `Conflict` when it is paid, being paid, or PayPal no
    /// longer offers the page (start a new checkout).
    #[tracing::instrument(name = "orders.resume", skip_all, fields(order_id = %id), err)]
    pub async fn resume(
        &self,
        caller: &str,
        id: Uuid,
        now: DateTime<Utc>,
    ) -> Result<String, OrderError> {
        let (order, role) = self.mine(caller, id).await?;
        marketplace_orders::step(order.state(), role, Action::Pay)?;
        let settled = self.settle(&order, now).await?;
        if settled.status != OrderStatus::AwaitingPayment || settled.money_taken {
            return Err(OrderError::Conflict);
        }
        settled.approve_url.ok_or(OrderError::Conflict)
    }

    /// A verified PayPal webhook about a one-time order.
    #[tracing::instrument(name = "orders.webhook", skip_all, err)]
    pub async fn webhook(
        &self,
        signature: &WebhookSignature,
        body: &str,
        now: DateTime<Utc>,
    ) -> Result<(), OrderError> {
        if !self
            .api
            .verify_webhook(signature, body)
            .await
            .map_err(upstream)?
        {
            return Err(OrderError::InvalidSignature);
        }
        let Some(paypal_order_id) = serde_json::from_str::<WebhookEvent>(body)
            .ok()
            .and_then(|event| event.paypal_order_id())
        else {
            return Ok(());
        };
        // Not one of ours (another app on the same PayPal account): done.
        let Some(order) = self
            .store
            .by_paypal_order(&paypal_order_id)
            .await
            .map_err(internal)?
        else {
            return Ok(());
        };
        self.settle(&order, now).await.map(|_| ())
    }

    async fn caller_email(&self, caller: &str) -> Result<Option<String>, OrderError> {
        Ok(self
            .store
            .person(caller)
            .await
            .map_err(internal)?
            .map(|(email, _)| email))
    }

    /// An order the caller is on, and their side; `NotFound` otherwise.
    async fn mine(&self, caller: &str, id: Uuid) -> Result<(Order, Role), OrderError> {
        let order = self
            .store
            .order(id)
            .await
            .map_err(internal)?
            .ok_or(OrderError::NotFound)?;
        let email = self.caller_email(caller).await?;
        let role = order
            .role(caller, email.as_deref())
            .ok_or(OrderError::NotFound)?;
        Ok((order, role))
    }

    fn view(order: Order, role: Role) -> OrderView {
        let actions = marketplace_orders::allowed(order.state(), role);
        OrderView {
            order,
            role,
            actions,
        }
    }

    /// The caller's orders as buyer and seller, newest first.
    #[tracing::instrument(name = "orders.list", skip_all, fields(count = tracing::field::Empty), err)]
    pub async fn list(&self, caller: &str) -> Result<Vec<OrderView>, OrderError> {
        let email = self.caller_email(caller).await?;
        let orders = self
            .store
            .for_person(caller, email.as_deref())
            .await
            .map_err(internal)?;
        let views: Vec<OrderView> = orders
            .into_iter()
            .filter_map(|order| {
                let role = order.role(caller, email.as_deref())?;
                Some(Self::view(order, role))
            })
            .collect();
        tracing::Span::current().record("count", views.len());
        Ok(views)
    }

    /// One order with its thread.
    #[tracing::instrument(name = "orders.get", skip_all, fields(order_id = %id), err)]
    pub async fn get(&self, caller: &str, id: Uuid) -> Result<OrderDetail, OrderError> {
        let (order, role) = self.mine(caller, id).await?;
        let thread = self.store.thread(id).await.map_err(internal)?;
        Ok(OrderDetail {
            view: Self::view(order, role),
            messages: thread.messages,
            deliveries: thread.deliveries,
            revisions: thread.revisions,
        })
    }

    /// Write in the order's thread.
    #[tracing::instrument(name = "orders.message", skip_all, fields(order_id = %id), err)]
    pub async fn message(
        &self,
        caller: &str,
        id: Uuid,
        body: &str,
        now: DateTime<Utc>,
    ) -> Result<OrderDetail, OrderError> {
        let (order, role) = self.mine(caller, id).await?;
        marketplace_orders::step(order.state(), role, Action::Message)?;
        let body = bounded(body, "The message is too long")?;
        if body.is_empty() {
            return Err(OrderError::Invalid("Write a message first"));
        }
        let author_name = match role {
            Role::Buyer => order.buyer_name.clone(),
            Role::Seller => order.seller_name.clone(),
        };
        self.store
            .add_message(
                id,
                caller,
                &Message {
                    id: Uuid::now_v7(),
                    author_role: role,
                    author_name,
                    body,
                    created_at: now,
                },
            )
            .await
            .map_err(internal)?;
        self.get(caller, id).await
    }

    /// The seller hands over files.
    #[tracing::instrument(name = "orders.deliver", skip_all, fields(order_id = %id, files = files.len()), err)]
    pub async fn deliver(
        &self,
        caller: &str,
        id: Uuid,
        message: &str,
        files: Vec<DeliveryFile>,
        now: DateTime<Utc>,
    ) -> Result<OrderDetail, OrderError> {
        let (order, role) = self.mine(caller, id).await?;
        marketplace_orders::step(order.state(), role, Action::Deliver)?;
        let message = bounded(message, "The note is too long")?;
        if files.is_empty() && message.is_empty() {
            return Err(OrderError::Invalid("Add a file or a note"));
        }
        if files.len() > MAX_DELIVERY_FILES
            || files.iter().any(|file| {
                file.kind != FileKind::Document
                    || file.ref_id.is_empty()
                    || file.ref_id.len() > 200
                    || file.name.chars().count() > 500
            })
        {
            return Err(OrderError::Invalid("Those files can't be delivered"));
        }
        let thread = self.store.thread(id).await.map_err(internal)?;
        let sequence = thread
            .deliveries
            .iter()
            .map(|delivery| delivery.sequence)
            .max()
            .unwrap_or(0)
            + 1;
        let delivered = self
            .store
            .deliver(
                id,
                order.status,
                caller,
                &Delivery {
                    id: Uuid::now_v7(),
                    sequence,
                    message,
                    files: files
                        .into_iter()
                        .map(|file| DeliveryFile {
                            linked: false,
                            ..file
                        })
                        .collect(),
                    created_at: now,
                },
            )
            .await
            .map_err(internal)?;
        if !delivered {
            return Err(OrderError::Conflict);
        }
        self.get(caller, id).await
    }

    /// The buyer asks for a revision.
    #[tracing::instrument(name = "orders.request_revision", skip_all, fields(order_id = %id), err)]
    pub async fn request_revision(
        &self,
        caller: &str,
        id: Uuid,
        note: &str,
        now: DateTime<Utc>,
    ) -> Result<OrderDetail, OrderError> {
        let (order, role) = self.mine(caller, id).await?;
        marketplace_orders::step(order.state(), role, Action::RequestRevision)?;
        let note = bounded(note, "The note is too long")?;
        if note.is_empty() {
            return Err(OrderError::Invalid("Say what should change"));
        }
        if !self
            .store
            .request_revision(
                id,
                caller,
                &Revision {
                    id: Uuid::now_v7(),
                    note,
                    created_at: now,
                },
            )
            .await
            .map_err(internal)?
        {
            return Err(OrderError::Conflict);
        }
        self.get(caller, id).await
    }

    /// The buyer accepts the delivery, or cancels an unpaid order.
    #[tracing::instrument(name = "orders.close", skip_all, fields(order_id = %id), err)]
    pub async fn close(
        &self,
        caller: &str,
        id: Uuid,
        action: Action,
        now: DateTime<Utc>,
    ) -> Result<OrderDetail, OrderError> {
        if !matches!(action, Action::Accept | Action::Cancel) {
            return Err(OrderError::Invalid("Not a closing step"));
        }
        let (order, role) = self.mine(caller, id).await?;
        let to = marketplace_orders::step(order.state(), role, action)?;
        // A buyer who already approved (or paid) at PayPal is charged: settle
        // first, so a paid order is never cancelled.
        if action == Action::Cancel {
            let settled = self.settle(&order, now).await?;
            if settled.status != OrderStatus::AwaitingPayment || settled.money_taken {
                return Err(OrderError::Conflict);
            }
        }
        if !self
            .store
            .set_status(id, order.status, to, now)
            .await
            .map_err(internal)?
        {
            return Err(OrderError::Conflict);
        }
        self.get(caller, id).await
    }
}
