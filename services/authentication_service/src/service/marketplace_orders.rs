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
    self, Action, Author, Expected, ExtensionOutcome, NotPaid, NoticeCopy, NoticeFacts, OrderState,
    OrderStatus, Package, PayPalOrderFacts, PayPalOrderStatus, PriceError, Role, StepRefused,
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
    /// PayPal's approval page while the order is unpaid.
    #[serde(skip)]
    pub paypal_approve_url: Option<String>,
    /// The capture that paid it.
    #[serde(skip)]
    pub paypal_capture_id: Option<String>,
    /// Due date: set when the work starts (payment with a brief, or the
    /// requirements arriving later); `None` while it waits on requirements.
    pub due_at: Option<DateTime<Utc>>,
    /// When it was paid.
    pub paid_at: Option<DateTime<Utc>>,
    /// When the buyer sent the requirements after paying.
    pub requirements_submitted_at: Option<DateTime<Utc>>,
    /// When the seller sent "Send reminder" (once per order).
    pub requirements_reminded_at: Option<DateTime<Utc>>,
    /// When the seller started without the requirements ("Skip brief").
    pub requirements_skipped_at: Option<DateTime<Utc>>,
    /// When the latest delivery came in (the review window starts then).
    pub delivered_at: Option<DateTime<Utc>>,
    /// When the site completed it at the end of the review window.
    pub auto_completed_at: Option<DateTime<Utc>>,
    /// The pending request for more time: when the seller asked.
    pub extension_requested_at: Option<DateTime<Utc>>,
    /// The pending request for more time: the date asked for.
    pub extension_due_at: Option<DateTime<Utc>>,
    /// The pending request for more time: why.
    pub extension_reason: Option<String>,
    /// The seller's task carrying the order. Shown to the seller only.
    pub task_id: Option<String>,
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

    /// Which side `caller` is on, if any. An imported order whose buyer had
    /// no account is the buyer's only once claimed ([`OrderStore::claim`]).
    pub fn role(&self, caller: &str) -> Option<Role> {
        if self.seller_user_id.as_deref() == Some(caller) {
            Some(Role::Seller)
        } else if self.buyer_user_id.as_deref() == Some(caller) {
            Some(Role::Buyer)
        } else {
            None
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
    pub author_role: Author,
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
    /// Requests for more time, oldest first.
    pub extensions: Vec<Extension>,
}

/// One request for more time and how it ended.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Extension {
    /// Id.
    pub id: Uuid,
    /// The due date when it was asked.
    pub previous_due_at: DateTime<Utc>,
    /// The date asked for.
    pub proposed_due_at: DateTime<Utc>,
    /// Why.
    pub reason: String,
    /// When the seller asked.
    pub requested_at: DateTime<Utc>,
    /// How it ended; `None` while pending.
    pub outcome: Option<marketplace_orders::ExtensionOutcome>,
    /// When it ended.
    pub decided_at: Option<DateTime<Utc>>,
}
pub trait OrderStore: Send + Sync + 'static {
    /// Adapter error retaining the original failure.
    type Error: std::error::Error + Send + Sync + 'static;

    /// An active listing.
    fn listing(
        &self,
        store_slug: &str,
        listing_slug: &str,
    ) -> impl Future<Output = Result<Option<Listing>, Self::Error>> + Send;
    /// An account's email, shown name and whether it proved the email.
    fn person(
        &self,
        user_id: &str,
    ) -> impl Future<Output = Result<Option<Person>, Self::Error>> + Send;
    /// Give `user_id` the imported orders bought under `email` that no
    /// account holds yet; how many it took.
    fn claim(
        &self,
        user_id: &str,
        email: &str,
    ) -> impl Future<Output = Result<u64, Self::Error>> + Send;
    /// Store a new order awaiting payment.
    fn insert(&self, order: &Order) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// Remember the PayPal order created for an order and its approval page.
    fn set_paypal_order(
        &self,
        id: Uuid,
        paypal_order_id: &str,
        approve_url: &str,
    ) -> impl Future<Output = Result<(), Self::Error>> + Send;
    /// One order.
    fn order(&self, id: Uuid) -> impl Future<Output = Result<Option<Order>, Self::Error>> + Send;
    /// The order a PayPal order was created for.
    fn by_paypal_order(
        &self,
        paypal_order_id: &str,
    ) -> impl Future<Output = Result<Option<Order>, Self::Error>> + Send;
    /// The order a PayPal capture paid.
    fn by_capture(
        &self,
        capture_id: &str,
    ) -> impl Future<Output = Result<Option<Order>, Self::Error>> + Send;
    /// Mark refunded, once, a paid order; `false` when it was not paid or is
    /// refunded already.
    fn mark_refunded(
        &self,
        id: Uuid,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// Mark paid, once: from `awaiting_payment`, or from `canceled` when a
    /// cancel raced a capture PayPal completed (the money wins). `false`
    /// when it was already paid.
    fn mark_paid(
        &self,
        id: Uuid,
        capture_id: &str,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// Orders where the account is buyer or seller, newest first.
    fn for_person(
        &self,
        user_id: &str,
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
    /// In one transaction: add a delivery, move the order `from` ->
    /// delivered and let `buyer_user_id` view its documents. Nothing is
    /// written unless the order is still in `from` and the seller owns every
    /// document.
    fn deliver(
        &self,
        id: Uuid,
        from: OrderStatus,
        by_user_id: &str,
        buyer_user_id: &str,
        delivery: &Delivery,
    ) -> impl Future<Output = Result<Delivered, Self::Error>> + Send;
    /// Add a revision request, count it and move delivered -> in_revision,
    /// only while revisions are left; `false` (nothing written) otherwise.
    fn request_revision(
        &self,
        id: Uuid,
        by_user_id: &str,
        revision: &Revision,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// Store the requirements and start the clock: awaiting_requirements ->
    /// in_progress, due `now` + the package's delivery days. `false`
    /// (nothing written) when the order no longer waits on them.
    fn submit_requirements(
        &self,
        id: Uuid,
        brief: &str,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// Put the order on `task_id`, a live document `seller_user_id` owns,
    /// unless the order already has a task.
    fn link_task(
        &self,
        id: Uuid,
        seller_user_id: &str,
        task_id: &str,
    ) -> impl Future<Output = Result<Linked, Self::Error>> + Send;
    /// The seller's "Send reminder", in one transaction: only for the
    /// order's seller while it waits on requirements, only once per order.
    /// Records the reminder, marks the order reminded and adds `message` to
    /// its thread. The buyer to notify comes back only when this call made
    /// the reminder.
    fn remind_requirements(
        &self,
        id: Uuid,
        seller_user_id: &str,
        message: &Message,
    ) -> impl Future<Output = Result<Reminded, Self::Error>> + Send;
    /// The seller starts without the requirements: awaiting_requirements ->
    /// in_progress, due `now` + delivery days, and `note` in the thread.
    /// `false` (nothing written) unless the caller is the seller and the
    /// order still waits.
    fn skip_requirements(
        &self,
        id: Uuid,
        seller_user_id: &str,
        note: &Message,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// Record that notice `key` goes to `recipient_user_id`, once: `true`
    /// only for the call that recorded it, and only while the order still
    /// waits on requirements and the recipient is its buyer or seller.
    fn record_notice(
        &self,
        id: Uuid,
        key: &str,
        recipient_user_id: &str,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// Paid orders still waiting on requirements, paid between `paid_from`
    /// and `paid_to`, oldest first, at most `limit`.
    fn awaiting_requirements(
        &self,
        paid_from: DateTime<Utc>,
        paid_to: DateTime<Utc>,
        limit: i64,
    ) -> impl Future<Output = Result<Vec<Order>, Self::Error>> + Send;
    /// Cancel an order that still waits on requirements, was never started
    /// and was paid at or before `paid_before`, adding `note` to its thread.
    /// `false` when it no longer qualifies.
    fn cancel_without_brief(
        &self,
        id: Uuid,
        paid_before: DateTime<Utc>,
        note: &Message,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// Delivered orders whose latest delivery came in at or before
    /// `delivered_to`, oldest delivery first, at most `limit`.
    fn delivered(
        &self,
        delivered_to: DateTime<Utc>,
        limit: i64,
    ) -> impl Future<Output = Result<Vec<Order>, Self::Error>> + Send;
    /// Record notice `key` for the delivery made at `delivered_at`, once:
    /// `true` only for the call that recorded it, only while that delivery
    /// is still the one under review and `recipient_user_id` is the order's
    /// buyer or seller.
    fn record_review_notice(
        &self,
        id: Uuid,
        key: &str,
        recipient_user_id: &str,
        delivered_at: DateTime<Utc>,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// Complete the order automatically, adding `note` to its thread, only
    /// while the delivery made at `delivered_at` is still the one under
    /// review: `false` (nothing written) when the buyer acted, the seller
    /// delivered again or another sweep completed it first.
    fn auto_complete(
        &self,
        id: Uuid,
        delivered_at: DateTime<Utc>,
        note: &Message,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// The seller asks for `proposed` as the new due date, in one
    /// transaction: only the order's seller, only while the work is owed
    /// with a due date, only for a later date, one pending request at a
    /// time. `false` (nothing written) otherwise.
    fn request_extension(
        &self,
        id: Uuid,
        seller_user_id: &str,
        request: &Extension,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
    /// End the pending request, in one transaction: accepted moves the due
    /// date to the requested one. `by_buyer`: only the order's buyer may;
    /// `None` is the site's 48-hour rule, which only accepts a request made
    /// at or before `requested_before`. The request's id when this call
    /// ended it; `None` when there was nothing to end.
    fn end_extension(
        &self,
        id: Uuid,
        by_buyer: Option<&str>,
        outcome: marketplace_orders::ExtensionOutcome,
        requested_before: DateTime<Utc>,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<Option<Uuid>, Self::Error>> + Send;
    /// Orders with a request for more time made at or before
    /// `requested_before` and still unanswered, oldest first.
    fn unanswered_extensions(
        &self,
        requested_before: DateTime<Utc>,
        limit: i64,
    ) -> impl Future<Output = Result<Vec<Order>, Self::Error>> + Send;
    /// Move `from` -> `to`; `false` when the order is no longer in `from`.
    fn set_status(
        &self,
        id: Uuid,
        from: OrderStatus,
        to: OrderStatus,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<bool, Self::Error>> + Send;
}

/// One notice about an order to one person: an in-app notification and an
/// email, both opening `path`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrderNotice {
    /// The order.
    pub order_id: Uuid,
    /// The notice key, one per order (e.g. `brief-reminder:24h`).
    pub key: String,
    /// The `"User"` id it goes to: the order's buyer or seller.
    pub recipient_user_id: String,
    /// The order's seller sent it ("Send reminder"); `None` for the site's
    /// own notices.
    pub sender_user_id: Option<String>,
    /// What it says.
    pub copy: NoticeCopy,
    /// The app path it opens: the order page (with the requirements form for
    /// a buyer who owes them).
    pub path: String,
}

/// Delivers order notices (in-app and email).
pub trait OrderNotifier: Send + Sync + 'static {
    /// Send one notice.
    fn notify(&self, notice: OrderNotice) -> impl Future<Output = anyhow::Result<()>> + Send;
}

/// What one reminder sweep did.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SweepReport {
    /// Orders looked at.
    pub scanned: usize,
    /// Buyer reminders sent: (order, notice key).
    pub buyer_reminders: Vec<(Uuid, &'static str)>,
    /// Orders whose seller was alerted.
    pub seller_alerts: Vec<Uuid>,
    /// Orders canceled for a brief that never came (only when switched on).
    pub canceled: Vec<Uuid>,
}

/// What one review-window sweep did, or (dry run) would do.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ReviewSweepReport {
    /// Delivered orders looked at.
    pub scanned: usize,
    /// Buyers reminded that their order completes tomorrow.
    pub reminded: Vec<Uuid>,
    /// Orders completed with notices to both sides.
    pub completed: Vec<Uuid>,
    /// Orders completed quietly: their window ended more than a day before.
    pub completed_quietly: Vec<Uuid>,
}

/// Most orders one sweep handles (legacy cap).
pub const SWEEP_CAP: i64 = 200;

/// The order page path.
pub fn order_path(id: Uuid) -> String {
    format!("/app/orders/{id}")
}

/// An account as orders see it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Person {
    /// Its email.
    pub email: String,
    /// Shown name.
    pub name: String,
    /// The account proved it receives mail at `email`.
    pub email_verified: bool,
}

/// What putting an order on a task did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Linked {
    /// The order is on the task (now, or already).
    Done,
    /// The order is on another task, or the task carries another order.
    Taken,
    /// The task is not the seller's live document.
    NotSellersTask,
}

/// What the seller's "Send reminder" did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Reminded {
    /// Sent now; notify this buyer.
    Sent {
        /// The buyer's `"User"` id.
        buyer_user_id: Option<String>,
    },
    /// A reminder was already sent for this order; nothing written.
    AlreadySent,
    /// Not the caller's order to remind, or it no longer waits; nothing written.
    NotWaiting,
}

/// What a delivery write did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Delivered {
    /// Stored and shared with the buyer.
    Done,
    /// The order moved meanwhile; nothing written.
    StatusChanged,
    /// A document is not the seller's; nothing written.
    NotSellersFiles,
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

/// The server's price of a package.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quote {
    /// Package title.
    pub package_title: String,
    /// Price in cents.
    pub amount_cents: i64,
    /// ISO currency.
    pub currency: String,
    /// Days to deliver after payment.
    pub delivery_days: i32,
    /// Revisions included; -1: unlimited.
    pub revisions: i32,
    /// Extra-word pricing, for the page's hint.
    pub word_pricing: Option<marketplace_orders::WordPricing>,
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
    /// When the delivery under review completes on its own; `None` unless
    /// delivered and automatic completion is on.
    pub review_due_at: Option<DateTime<Utc>>,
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
    /// Requests for more time.
    pub extensions: Vec<Extension>,
}

/// The PayPal webhook events about one-time orders.
#[derive(Debug, Deserialize)]
struct WebhookEvent {
    event_type: String,
    resource: serde_json::Value,
}

/// What a webhook event names.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Target {
    /// A PayPal checkout order.
    Order(String),
    /// A capture (a refund names only the capture it returns).
    Capture(String),
}

impl WebhookEvent {
    /// Whether PayPal returned money: a refund or a reversal of a capture.
    fn is_refund(&self) -> bool {
        matches!(
            self.event_type.as_str(),
            "PAYMENT.CAPTURE.REFUNDED" | "PAYMENT.CAPTURE.REVERSED"
        )
    }

    /// The order (or capture) the event is about.
    fn target(&self) -> Option<Target> {
        let resource = &self.resource;
        let text = |value: Option<&serde_json::Value>| {
            value.and_then(serde_json::Value::as_str).map(str::to_owned)
        };
        if self.event_type.starts_with("CHECKOUT.ORDER.") {
            return text(resource.get("id")).map(Target::Order);
        }
        let related = resource
            .get("supplementary_data")
            .and_then(|data| data.get("related_ids"));
        if let Some(order) = text(related.and_then(|ids| ids.get("order_id"))) {
            return Some(Target::Order(order));
        }
        if let Some(capture) = text(related.and_then(|ids| ids.get("capture_id"))) {
            return Some(Target::Capture(capture));
        }
        if self.event_type == "PAYMENT.CAPTURE.REFUNDED" {
            // A refund links up to the capture it returns.
            return resource
                .get("links")
                .and_then(serde_json::Value::as_array)?
                .iter()
                .find(|link| link.get("rel").and_then(serde_json::Value::as_str) == Some("up"))
                .and_then(|link| link.get("href").and_then(serde_json::Value::as_str))
                .and_then(|href| href.split_once("/captures/"))
                .map(|(_, rest)| rest.split(['/', '?']).next().unwrap_or_default().to_owned())
                .filter(|capture| !capture.is_empty())
                .map(Target::Capture);
        }
        text(resource.get("id")).map(Target::Capture)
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
    /// Review window length and whether automatic completion runs.
    review: (chrono::Duration, marketplace_orders::SweepMode),
}

impl<A: PayPalOrdersApi, S: OrderStore> MarketplaceOrders<A, S> {
    /// The service; automatic completion off, 3-day window.
    pub fn new(api: A, store: S) -> Self {
        Self {
            api,
            store,
            review: (
                marketplace_orders::review_window(None),
                marketplace_orders::SweepMode::Off,
            ),
        }
    }

    /// The review window and whether automatic completion runs: orders show
    /// a completion countdown only while it is on.
    #[must_use]
    pub fn with_review(
        mut self,
        window: chrono::Duration,
        mode: marketplace_orders::SweepMode,
    ) -> Self {
        self.review = (window, mode);
        self
    }

    /// The configured review window and switch, for the sweep.
    pub fn review(&self) -> (chrono::Duration, marketplace_orders::SweepMode) {
        self.review
    }

    /// The listing, package, words and price a request buys.
    async fn priced(
        &self,
        request: &CheckoutRequest,
    ) -> Result<(Listing, Package, u32, i64), OrderError> {
        let listing = self
            .store
            .listing(&request.store_slug, &request.listing_slug)
            .await
            .map_err(internal)?
            .ok_or(OrderError::NotFound)?;
        let package = listing
            .packages
            .iter()
            .find(|package| package.key == request.package_key)
            .cloned()
            .ok_or(OrderError::NotFound)?;
        let words = request.words.unwrap_or(0);
        let amount_cents = marketplace_orders::price_cents(&package, words).map_err(|error| {
            OrderError::Invalid(match error {
                PriceError::NoPrice => "This package has no price",
                PriceError::TooManyWords => "Too many words",
            })
        })?;
        Ok((listing, package, words, amount_cents))
    }

    /// What `request` would cost: the one price the checkout page shows.
    #[tracing::instrument(name = "orders.quote", skip_all, err)]
    pub async fn quote(&self, request: &CheckoutRequest) -> Result<Quote, OrderError> {
        let (listing, package, _, amount_cents) = self.priced(request).await?;
        let revisions = marketplace_orders::package_revisions(&package);
        Ok(Quote {
            package_title: package.title,
            amount_cents,
            currency: listing.currency,
            delivery_days: package.delivery_days,
            revisions,
            word_pricing: package.word_pricing,
        })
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
        let (listing, package, words, amount_cents) = self.priced(request).await?;
        if listing.seller_user_id == buyer {
            return Err(OrderError::Invalid("You can't order your own listing"));
        }
        let brief = bounded(&request.brief, "The brief is too long")?;
        let Person { email, name, .. } = self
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
                .as_ref()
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
            revisions_allowed: marketplace_orders::package_revisions(&package),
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
            created_at: now,
        };
        tracing::Span::current().record("order_id", tracing::field::display(order.id));
        self.store.insert(&order).await.map_err(internal)?;
        let page = format!(
            "{}/app/orders/{}",
            app_origin.trim_end_matches('/'),
            order.id
        );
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
                    .set_status(
                        order.id,
                        OrderStatus::AwaitingPayment,
                        OrderStatus::Canceled,
                        now,
                    )
                    .await
                    .map_err(internal)?;
                return Err(upstream(error));
            }
        };
        self.store
            .set_paypal_order(order.id, &created.id, &created.approve_url)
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
                tracing::error!(alert = "marketplace_payment_mismatch", order_id = %order.id, refusal = %refusal, "paypal order does not match the stored order; not marked paid");
                Err(OrderError::Invalid(
                    "PayPal's payment does not match this order",
                ))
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
        settled
            .approve_url
            .or(order.paypal_approve_url)
            .ok_or(OrderError::Conflict)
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
        let Ok(event) = serde_json::from_str::<WebhookEvent>(body) else {
            return Ok(());
        };
        let order = match event.target() {
            Some(Target::Order(id)) => self.store.by_paypal_order(&id).await,
            Some(Target::Capture(id)) => self.store.by_capture(&id).await,
            None => return Ok(()),
        }
        .map_err(internal)?;
        // Not one of ours (another app on the same PayPal account): done.
        let Some(order) = order else {
            return Ok(());
        };
        if event.is_refund() {
            return self.refund(&order, now).await;
        }
        self.settle(&order, now).await.map(|_| ())
    }

    /// PayPal says it returned money: read the order back and mark it
    /// refunded only when PayPal shows the paying capture fully refunded.
    async fn refund(&self, order: &Order, now: DateTime<Utc>) -> Result<(), OrderError> {
        let (Some(paypal_order_id), Some(capture_id)) = (
            order.paypal_order_id.as_deref(),
            order.paypal_capture_id.as_deref(),
        ) else {
            return Ok(());
        };
        let Some(facts) = self.api.order(paypal_order_id).await.map_err(upstream)? else {
            return Ok(());
        };
        match marketplace_orders::capture_refunded(&facts, capture_id) {
            Some(true) => {
                if self
                    .store
                    .mark_refunded(order.id, now)
                    .await
                    .map_err(internal)?
                {
                    tracing::info!(order_id = %order.id, "marketplace order refunded");
                }
            }
            Some(false) => {
                tracing::warn!(alert = "marketplace_partial_refund", order_id = %order.id, "paypal returned part of an order's payment; the order is unchanged");
            }
            None => {}
        }
        Ok(())
    }

    /// Give the caller the imported orders bought under their email, once
    /// they proved they receive mail there. An unproven email claims nothing.
    async fn claim(&self, caller: &str) -> Result<(), OrderError> {
        let Some(person) = self.store.person(caller).await.map_err(internal)? else {
            return Ok(());
        };
        if !person.email_verified {
            return Ok(());
        }
        let claimed = self
            .store
            .claim(caller, &person.email)
            .await
            .map_err(internal)?;
        if claimed > 0 {
            tracing::info!(claimed, "claimed imported marketplace orders");
        }
        Ok(())
    }

    /// An order the caller is on, and their side; `NotFound` otherwise.
    async fn mine(&self, caller: &str, id: Uuid) -> Result<(Order, Role), OrderError> {
        let order = self
            .store
            .order(id)
            .await
            .map_err(internal)?
            .ok_or(OrderError::NotFound)?;
        if let Some(role) = order.role(caller) {
            return Ok((order, role));
        }
        // An imported order may be the caller's once claimed.
        if order.buyer_user_id.is_none() {
            self.claim(caller).await?;
            let order = self
                .store
                .order(id)
                .await
                .map_err(internal)?
                .ok_or(OrderError::NotFound)?;
            if let Some(role) = order.role(caller) {
                return Ok((order, role));
            }
        }
        Err(OrderError::NotFound)
    }

    fn view(&self, mut order: Order, role: Role) -> OrderView {
        let pending = order.extension_requested_at.is_some();
        let actions: Vec<Action> = marketplace_orders::allowed(order.state(), role)
            .into_iter()
            .filter(|action| match action {
                // One request at a time, and only with a date to move.
                Action::RequestExtension => !pending && order.due_at.is_some(),
                Action::DecideExtension => pending,
                _ => true,
            })
            .collect();
        let (window, mode) = self.review;
        let review_due_at = (order.status == OrderStatus::Delivered
            && mode == marketplace_orders::SweepMode::On)
            .then_some(order.delivered_at)
            .flatten()
            .map(|delivered| marketplace_orders::review_due(delivered, window));
        // The task is the seller's own; the buyer never learns its id.
        if role == Role::Buyer {
            order.task_id = None;
        }
        OrderView {
            order,
            role,
            actions,
            review_due_at,
        }
    }

    /// The caller's orders as buyer and seller, newest first.
    #[tracing::instrument(name = "orders.list", skip_all, fields(count = tracing::field::Empty), err)]
    pub async fn list(&self, caller: &str) -> Result<Vec<OrderView>, OrderError> {
        self.claim(caller).await?;
        let orders = self.store.for_person(caller).await.map_err(internal)?;
        let views: Vec<OrderView> = orders
            .into_iter()
            .filter_map(|order| {
                let role = order.role(caller)?;
                Some(self.view(order, role))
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
            view: self.view(order, role),
            messages: thread.messages,
            deliveries: thread.deliveries,
            revisions: thread.revisions,
            extensions: thread.extensions,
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
                    author_role: role.into(),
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
        let buyer = order
            .buyer_user_id
            .as_deref()
            .ok_or(OrderError::Invalid("The buyer has no Quewd account yet"))?;
        let delivered = self
            .store
            .deliver(
                id,
                order.status,
                caller,
                buyer,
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
        match delivered {
            Delivered::Done => self.get(caller, id).await,
            Delivered::StatusChanged => Err(OrderError::Conflict),
            Delivered::NotSellersFiles => Err(OrderError::Invalid("Deliver only files you own")),
        }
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

    /// The buyer sends the requirements of a paid order; the clock starts.
    #[tracing::instrument(name = "orders.submit_requirements", skip_all, fields(order_id = %id), err)]
    pub async fn submit_requirements(
        &self,
        caller: &str,
        id: Uuid,
        brief: &str,
        now: DateTime<Utc>,
    ) -> Result<OrderDetail, OrderError> {
        let (order, role) = self.mine(caller, id).await?;
        marketplace_orders::step(order.state(), role, Action::SubmitRequirements)?;
        let brief = bounded(brief, "The requirements are too long")?;
        if brief.is_empty() {
            return Err(OrderError::Invalid("Write the requirements first"));
        }
        if !self
            .store
            .submit_requirements(id, &brief, now)
            .await
            .map_err(internal)?
        {
            return Err(OrderError::Conflict);
        }
        self.get(caller, id).await
    }

    /// The seller puts the order on one of their tasks.
    #[tracing::instrument(name = "orders.link_task", skip_all, fields(order_id = %id), err)]
    pub async fn link_task(
        &self,
        caller: &str,
        id: Uuid,
        task_id: &str,
    ) -> Result<OrderDetail, OrderError> {
        let (order, role) = self.mine(caller, id).await?;
        marketplace_orders::step(order.state(), role, Action::LinkTask)?;
        let task_id = task_id.trim();
        if task_id.is_empty() || task_id.len() > 200 {
            return Err(OrderError::Invalid("That task can't be used"));
        }
        match self
            .store
            .link_task(id, caller, task_id)
            .await
            .map_err(internal)?
        {
            Linked::Done => self.get(caller, id).await,
            Linked::Taken => Err(OrderError::Conflict),
            Linked::NotSellersTask => Err(OrderError::Invalid("Use one of your own tasks")),
        }
    }

    /// The seller reminds the buyer to send the requirements (legacy "Send
    /// reminder"): once per order, while it waits on them. The reminder is a
    /// message from the seller in the order's thread plus a notification and
    /// email to the buyer that open the requirements form.
    #[tracing::instrument(name = "orders.remind_requirements", skip_all, fields(order_id = %id), err)]
    pub async fn remind_requirements(
        &self,
        notifier: &impl OrderNotifier,
        caller: &str,
        id: Uuid,
        now: DateTime<Utc>,
    ) -> Result<OrderDetail, OrderError> {
        let (order, role) = self.mine(caller, id).await?;
        marketplace_orders::step(order.state(), role, Action::RemindRequirements)?;
        let reminded = self
            .store
            .remind_requirements(
                id,
                caller,
                &Message {
                    id: Uuid::now_v7(),
                    author_role: Author::Seller,
                    author_name: order.seller_name.clone(),
                    body: marketplace_orders::MANUAL_REMINDER_MESSAGE.to_owned(),
                    created_at: now,
                },
            )
            .await
            .map_err(internal)?;
        match reminded {
            Reminded::Sent { buyer_user_id } => {
                if let Some(buyer) = buyer_user_id {
                    // Recorded first, sent after: a failed send is logged,
                    // never retried into a second reminder.
                    let notice = OrderNotice {
                        order_id: id,
                        key: marketplace_orders::MANUAL_REMINDER_KEY.to_owned(),
                        recipient_user_id: buyer,
                        sender_user_id: Some(caller.to_owned()),
                        copy: marketplace_orders::manual_reminder_copy(),
                        path: order_path(id),
                    };
                    if let Err(error) = notifier.notify(notice).await {
                        tracing::error!(order_id = %id, ?error, "requirements reminder not delivered");
                    }
                }
                self.get(caller, id).await
            }
            // The reminder already went: the page shows "Reminder sent".
            Reminded::AlreadySent => self.get(caller, id).await,
            Reminded::NotWaiting => Err(OrderError::Conflict),
        }
    }

    /// The seller starts without the requirements (legacy "Skip brief"):
    /// the clock starts now.
    #[tracing::instrument(name = "orders.skip_requirements", skip_all, fields(order_id = %id), err)]
    pub async fn skip_requirements(
        &self,
        caller: &str,
        id: Uuid,
        now: DateTime<Utc>,
    ) -> Result<OrderDetail, OrderError> {
        let (order, role) = self.mine(caller, id).await?;
        marketplace_orders::step(order.state(), role, Action::SkipRequirements)?;
        let note = Message {
            id: Uuid::now_v7(),
            author_role: Author::System,
            author_name: order.seller_name.clone(),
            body: format!("{} started without the brief.", order.seller_name),
            created_at: now,
        };
        if !self
            .store
            .skip_requirements(id, caller, &note)
            .await
            .map_err(internal)?
        {
            return Err(OrderError::Conflict);
        }
        self.get(caller, id).await
    }

    /// The seller asks for a later delivery date (legacy rule O8). The
    /// buyer is told and has 48 hours to answer; no answer accepts it.
    #[tracing::instrument(name = "orders.request_extension", skip_all, fields(order_id = %id), err)]
    pub async fn request_extension(
        &self,
        notifier: &impl OrderNotifier,
        caller: &str,
        id: Uuid,
        proposed_due_at: DateTime<Utc>,
        reason: &str,
        now: DateTime<Utc>,
    ) -> Result<OrderDetail, OrderError> {
        let (order, role) = self.mine(caller, id).await?;
        marketplace_orders::step(order.state(), role, Action::RequestExtension)?;
        let reason = reason.trim();
        if reason.chars().count() > marketplace_orders::EXTENSION_REASON_MAX {
            return Err(OrderError::Invalid("The reason is too long"));
        }
        if order.due_at.is_none_or(|due| proposed_due_at <= due) {
            return Err(OrderError::Invalid(
                "Pick a date after the current delivery date",
            ));
        }
        let request = Extension {
            id: Uuid::now_v7(),
            previous_due_at: order.due_at.unwrap_or(now),
            proposed_due_at,
            reason: reason.to_owned(),
            requested_at: now,
            outcome: None,
            decided_at: None,
        };
        if !self
            .store
            .request_extension(id, caller, &request)
            .await
            .map_err(internal)?
        {
            return Err(OrderError::Conflict);
        }
        if let Some(buyer) = order.buyer_user_id.as_deref() {
            self.deliver_notice(
                notifier,
                id,
                "extension-requested",
                buyer,
                marketplace_orders::extension_requested_copy(proposed_due_at, reason),
            )
            .await;
        }
        self.get(caller, id).await
    }

    /// The buyer accepts (the new date applies at once) or declines (the
    /// seller is told) the pending request for more time.
    #[tracing::instrument(name = "orders.decide_extension", skip_all, fields(order_id = %id), err)]
    pub async fn decide_extension(
        &self,
        notifier: &impl OrderNotifier,
        caller: &str,
        id: Uuid,
        accept: bool,
        now: DateTime<Utc>,
    ) -> Result<OrderDetail, OrderError> {
        let (order, role) = self.mine(caller, id).await?;
        marketplace_orders::step(order.state(), role, Action::DecideExtension)?;
        let outcome = if accept {
            ExtensionOutcome::Accepted
        } else {
            ExtensionOutcome::Declined
        };
        if self
            .store
            .end_extension(id, Some(caller), outcome, now, now)
            .await
            .map_err(internal)?
            .is_none()
        {
            return Err(OrderError::Conflict);
        }
        if !accept && let Some(seller) = order.seller_user_id.as_deref() {
            self.deliver_notice(
                notifier,
                id,
                "extension-declined",
                seller,
                marketplace_orders::extension_declined_copy(),
            )
            .await;
        }
        self.get(caller, id).await
    }

    /// Requests for more time unanswered for 48 hours are accepted (legacy
    /// `applyLapsedExtensions`; no notice on an order, as legacy). `DryRun`
    /// lists them and changes nothing.
    #[tracing::instrument(name = "orders.extension_sweep", skip_all, err)]
    pub async fn extension_sweep(
        &self,
        now: DateTime<Utc>,
        mode: marketplace_orders::SweepMode,
    ) -> Result<Vec<Uuid>, OrderError> {
        use marketplace_orders::SweepMode;
        if mode == SweepMode::Off {
            return Ok(Vec::new());
        }
        let before = now - marketplace_orders::EXTENSION_ANSWER_WINDOW;
        let orders = self
            .store
            .unanswered_extensions(before, SWEEP_CAP)
            .await
            .map_err(internal)?;
        let mut accepted = Vec::new();
        for order in orders {
            if mode == SweepMode::DryRun
                || self
                    .store
                    .end_extension(order.id, None, ExtensionOutcome::AutoAccepted, before, now)
                    .await
                    .map_err(internal)?
                    .is_some()
            {
                accepted.push(order.id);
            }
        }
        tracing::info!(dry_run = mode == SweepMode::DryRun, accepted = ?accepted, "extension sweep");
        Ok(accepted)
    }

    /// The brief-reminder sweep (legacy `brief-reminders.ts`, every 15
    /// minutes): for each paid order still waiting on requirements, the
    /// buyer's latest due reminder (24 hours, 72 hours, 7 days after
    /// payment) and the seller's one alert at 72 hours, each sent once;
    /// nothing for orders paid more than 9 days ago. With `cancel_without_brief`
    /// on, orders 14 days without a brief are canceled (legacy O2; off by
    /// default because it ends a paid order).
    #[tracing::instrument(name = "orders.brief_reminder_sweep", skip_all, err)]
    pub async fn brief_reminder_sweep(
        &self,
        notifier: &impl OrderNotifier,
        now: DateTime<Utc>,
        cancel_without_brief: bool,
    ) -> Result<SweepReport, OrderError> {
        let mut report = SweepReport::default();
        let orders = self
            .store
            .awaiting_requirements(
                now - marketplace_orders::BRIEF_REMINDER_LOOKBACK,
                now - marketplace_orders::BriefReminderStep::ALL[0].1,
                SWEEP_CAP,
            )
            .await
            .map_err(internal)?;
        report.scanned = orders.len();
        for order in &orders {
            let Some(paid_at) = order.paid_at else {
                continue;
            };
            let Some(step) = marketplace_orders::due_brief_reminder(paid_at, now) else {
                continue;
            };
            let amount = marketplace_orders::notice_amount(order.amount_cents);
            let summary = marketplace_orders::notice_summary(
                &order.title,
                &order.package_title,
                order.words,
                &amount,
            );
            let facts = NoticeFacts {
                listing: &order.title,
                delivery_days: order.delivery_days,
                buyer_name: &order.buyer_name,
                amount: &amount,
                summary: &summary,
            };
            if let Some(buyer) = order.buyer_user_id.as_deref()
                && self
                    .send_once(
                        notifier,
                        order.id,
                        step.key(),
                        buyer,
                        marketplace_orders::brief_reminder_copy(step, facts),
                        now,
                    )
                    .await?
            {
                report.buyer_reminders.push((order.id, step.key()));
            }
            if marketplace_orders::seller_brief_alert_due(paid_at, now)
                && let Some(seller) = order.seller_user_id.as_deref()
                && self
                    .send_once(
                        notifier,
                        order.id,
                        marketplace_orders::SELLER_BRIEF_ALERT_KEY,
                        seller,
                        marketplace_orders::seller_brief_alert_copy(facts),
                        now,
                    )
                    .await?
            {
                report.seller_alerts.push(order.id);
            }
        }
        if cancel_without_brief {
            let overdue = self
                .store
                .awaiting_requirements(
                    DateTime::<Utc>::MIN_UTC,
                    now - marketplace_orders::NO_BRIEF_CANCEL_AFTER,
                    SWEEP_CAP,
                )
                .await
                .map_err(internal)?;
            for order in overdue {
                let note = Message {
                    id: Uuid::now_v7(),
                    author_role: Author::System,
                    author_name: "Quewd".to_owned(),
                    body: "Canceled: no brief arrived within 14 days of payment. The seller refunds the payment in PayPal.".to_owned(),
                    created_at: now,
                };
                if self
                    .store
                    .cancel_without_brief(
                        order.id,
                        now - marketplace_orders::NO_BRIEF_CANCEL_AFTER,
                        &note,
                    )
                    .await
                    .map_err(internal)?
                {
                    report.canceled.push(order.id);
                }
            }
        }
        tracing::info!(
            scanned = report.scanned,
            buyer_reminders = report.buyer_reminders.len(),
            seller_alerts = report.seller_alerts.len(),
            canceled = report.canceled.len(),
            "brief reminder sweep"
        );
        Ok(report)
    }

    /// The review-window sweep (legacy `runAutoCompletion`): a delivery
    /// left alone for `window` completes on its own, as if the buyer
    /// accepted it, and both sides are told; the day before, the buyer is
    /// reminded once. A window that ended more than a day before the run
    /// completes quietly. Only the latest delivery counts: a new delivery
    /// or a revision request restarts or clears the window. No money moves.
    /// `DryRun` returns what it would do and writes and sends nothing.
    #[tracing::instrument(name = "orders.review_sweep", skip_all, err)]
    pub async fn review_sweep(
        &self,
        notifier: &impl OrderNotifier,
        now: DateTime<Utc>,
        window: chrono::Duration,
        mode: marketplace_orders::SweepMode,
    ) -> Result<ReviewSweepReport, OrderError> {
        use marketplace_orders::SweepMode;
        let mut report = ReviewSweepReport::default();
        if mode == SweepMode::Off {
            return Ok(report);
        }
        let dry = mode == SweepMode::DryRun;
        // Reminders reach 24 hours before the end of the window.
        let orders = self
            .store
            .delivered(now - window + chrono::Duration::hours(24), SWEEP_CAP)
            .await
            .map_err(internal)?;
        report.scanned = orders.len();
        for order in &orders {
            let Some(delivered_at) = order.delivered_at else {
                continue;
            };
            let due = marketplace_orders::review_due(delivered_at, window);
            if now >= due {
                let quiet = now - due > marketplace_orders::AUTO_COMPLETE_NOTIFY_WITHIN;
                if !dry {
                    let note = Message {
                        id: Uuid::now_v7(),
                        author_role: Author::System,
                        author_name: "Quewd".to_owned(),
                        body: marketplace_orders::auto_completed_note(window),
                        created_at: now,
                    };
                    if !self
                        .store
                        .auto_complete(order.id, delivered_at, &note)
                        .await
                        .map_err(internal)?
                    {
                        continue;
                    }
                    if !quiet {
                        let copy = marketplace_orders::auto_completed_copy(&order.title);
                        for recipient in [&order.buyer_user_id, &order.seller_user_id]
                            .into_iter()
                            .flatten()
                        {
                            self.deliver_notice(
                                notifier,
                                order.id,
                                "auto-completed",
                                recipient,
                                copy.clone(),
                            )
                            .await;
                        }
                    }
                }
                if quiet {
                    report.completed_quietly.push(order.id);
                } else {
                    report.completed.push(order.id);
                }
            } else if marketplace_orders::auto_complete_reminder_due(due, now)
                && let Some(buyer) = order.buyer_user_id.as_deref()
            {
                let key = marketplace_orders::auto_complete_reminder_key(delivered_at);
                if dry {
                    report.reminded.push(order.id);
                    continue;
                }
                if self
                    .store
                    .record_review_notice(order.id, &key, buyer, delivered_at, now)
                    .await
                    .map_err(internal)?
                {
                    self.deliver_notice(
                        notifier,
                        order.id,
                        &key,
                        buyer,
                        marketplace_orders::auto_complete_reminder_copy(&order.title),
                    )
                    .await;
                    report.reminded.push(order.id);
                }
            }
        }
        tracing::info!(
            dry_run = dry,
            scanned = report.scanned,
            reminded = ?report.reminded,
            completed = ?report.completed,
            completed_quietly = ?report.completed_quietly,
            "review sweep"
        );
        Ok(report)
    }

    /// Send one notice already recorded (or, for the completion notice,
    /// already decided by the conditional write); a failed send is logged.
    async fn deliver_notice(
        &self,
        notifier: &impl OrderNotifier,
        order_id: Uuid,
        key: &str,
        recipient: &str,
        copy: NoticeCopy,
    ) {
        let notice = OrderNotice {
            order_id,
            key: key.to_owned(),
            recipient_user_id: recipient.to_owned(),
            sender_user_id: None,
            copy,
            path: order_path(order_id),
        };
        if let Err(error) = notifier.notify(notice).await {
            tracing::error!(%order_id, key, ?error, "order notice not delivered");
        }
    }

    /// Record notice `key` for `recipient` and send it, once. A notice whose
    /// record already exists (sent before, or by a concurrent sweep) is not
    /// sent again; a send that fails after recording is logged, not retried.
    async fn send_once(
        &self,
        notifier: &impl OrderNotifier,
        order_id: Uuid,
        key: &str,
        recipient: &str,
        copy: NoticeCopy,
        now: DateTime<Utc>,
    ) -> Result<bool, OrderError> {
        if !self
            .store
            .record_notice(order_id, key, recipient, now)
            .await
            .map_err(internal)?
        {
            return Ok(false);
        }
        let notice = OrderNotice {
            order_id,
            key: key.to_owned(),
            recipient_user_id: recipient.to_owned(),
            sender_user_id: None,
            copy,
            path: order_path(order_id),
        };
        if let Err(error) = notifier.notify(notice).await {
            tracing::error!(%order_id, key, ?error, "order notice not delivered");
        }
        Ok(true)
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
