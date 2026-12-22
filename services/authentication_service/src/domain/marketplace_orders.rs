//! Marketplace orders: a buyer pays once (PayPal Orders) for one package of a
//! listing, then the seller delivers and the buyer accepts or asks for a
//! revision.
//!
//! Everything here is a pure function of its inputs: the price of a package,
//! which step each party may take in each status, and whether PayPal's answer
//! proves the order was paid.
//!
//! States and steps:
//!
//! | from              | step              | by     | to                |
//! |-------------------|-------------------|--------|-------------------|
//! | awaiting_payment  | pay (capture)     | PayPal | in_progress, or awaiting_requirements without a brief |
//! | awaiting_payment  | cancel            | buyer  | canceled          |
//! | awaiting_requirements | submit requirements | buyer | in_progress (the clock starts) |
//! | awaiting_requirements | skip requirements | seller | in_progress (the clock starts) |
//! | awaiting_requirements | remind            | seller | awaiting_requirements |
//! | in_progress       | deliver           | seller | delivered         |
//! | in_revision       | deliver           | seller | delivered         |
//! | delivered         | request revision  | buyer  | in_revision       |
//! | delivered         | accept            | buyer  | complete          |
//! | any paid status   | refund (PayPal)   | PayPal | refunded          |
//!
//! Always true: an order is past `awaiting_payment` only through a verified
//! completed capture of exactly its amount (or the one-time import of an order
//! the old site already took payment for); revisions used never exceed the
//! package's allowance; `canceled` and `refunded` are final, and `complete`
//! leaves only through a refund; an order waiting on requirements has no due
//! date (its clock starts when the buyer submits them, legacy Quew rule).

use serde::{Deserialize, Serialize};

#[cfg(test)]
mod test;

/// Where an order is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrderStatus {
    /// Created; the buyer has not paid yet.
    AwaitingPayment,
    /// Paid, but the buyer has not sent the requirements yet: no due date.
    AwaitingRequirements,
    /// Paid; the seller is working on it.
    InProgress,
    /// The seller delivered; the buyer reviews it.
    Delivered,
    /// The buyer asked for a revision.
    InRevision,
    /// The buyer accepted the delivery. Final.
    Complete,
    /// Cancelled before payment. Final.
    Canceled,
    /// PayPal returned the buyer's money. Final.
    Refunded,
}

impl OrderStatus {
    /// The stored name.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::AwaitingPayment => "awaiting_payment",
            Self::AwaitingRequirements => "awaiting_requirements",
            Self::InProgress => "in_progress",
            Self::Delivered => "delivered",
            Self::InRevision => "in_revision",
            Self::Complete => "complete",
            Self::Canceled => "canceled",
            Self::Refunded => "refunded",
        }
    }

    /// The status a stored name names.
    pub fn parse(value: &str) -> Option<Self> {
        Some(match value {
            "awaiting_payment" => Self::AwaitingPayment,
            "awaiting_requirements" => Self::AwaitingRequirements,
            "in_progress" => Self::InProgress,
            "delivered" => Self::Delivered,
            "in_revision" => Self::InRevision,
            "complete" => Self::Complete,
            "canceled" => Self::Canceled,
            "refunded" => Self::Refunded,
            _ => return None,
        })
    }
}

/// Which side of an order someone is on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    /// Paid for it.
    Buyer,
    /// Sells the listing.
    Seller,
}

/// Who wrote a message in an order's thread.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Author {
    /// The buyer.
    Buyer,
    /// The seller.
    Seller,
    /// The site itself (a notice, e.g. from the old site's order history).
    System,
}

impl From<Role> for Author {
    fn from(role: Role) -> Self {
        match role {
            Role::Buyer => Self::Buyer,
            Role::Seller => Self::Seller,
        }
    }
}

/// A step a party asks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    /// Write in the order's thread.
    Message,
    /// Hand over files (seller).
    Deliver,
    /// Ask for changes to a delivery (buyer).
    RequestRevision,
    /// Accept a delivery (buyer).
    Accept,
    /// Drop an unpaid order (buyer).
    Cancel,
    /// Pay at PayPal (buyer).
    Pay,
    /// Send the requirements; starts the clock (buyer).
    SubmitRequirements,
    /// Put the order on one of the seller's tasks (seller).
    LinkTask,
    /// Remind the buyer to send the requirements (seller, while waiting).
    RemindRequirements,
    /// Start without the requirements; the clock starts (seller, while
    /// waiting). Legacy "Skip brief".
    SkipRequirements,
    /// Ask the buyer for a later delivery date (seller, while the work is
    /// owed and no request is pending).
    RequestExtension,
    /// Accept or decline the seller's pending request for more time (buyer).
    DecideExtension,
}

/// Why a step is refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum StepRefused {
    /// The other party takes this step.
    #[error("not your step")]
    WrongParty,
    /// The order is not in a status that allows it.
    #[error("not allowed in this status")]
    WrongStatus,
    /// Every revision of the package is used.
    #[error("no revisions left")]
    NoRevisionsLeft,
}

/// Stored revision cap meaning "no cap" (legacy `UNLIMITED_QUEW_REVISIONS`).
pub const UNLIMITED_REVISIONS: i32 = -1;

/// The revisions a package grants: its saved count, or unlimited when it
/// has none (legacy rule O7).
pub fn package_revisions(package: &Package) -> i32 {
    match package.revision_count {
        Some(count) => count.max(0),
        None => UNLIMITED_REVISIONS,
    }
}

/// Whether another revision may be asked for.
pub fn revisions_left(state: OrderState) -> bool {
    state.revisions_allowed < 0 || state.revisions_used < state.revisions_allowed
}

/// The order facts a step depends on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OrderState {
    /// Where it is.
    pub status: OrderStatus,
    /// Revisions the package includes; [`UNLIMITED_REVISIONS`]: no cap.
    pub revisions_allowed: i32,
    /// Revisions asked for so far.
    pub revisions_used: i32,
}

/// The status after `role` takes `action`, or why they may not.
/// `Message` and `Pay` leave the status as it is (payment moves it only
/// through [`paid_capture`]).
pub fn step(state: OrderState, role: Role, action: Action) -> Result<OrderStatus, StepRefused> {
    use Action as A;
    use OrderStatus as S;
    let party = |wanted: Role| {
        if role == wanted {
            Ok(())
        } else {
            Err(StepRefused::WrongParty)
        }
    };
    match action {
        A::Message => match state.status {
            S::Canceled | S::Refunded => Err(StepRefused::WrongStatus),
            status => Ok(status),
        },
        A::Pay => {
            party(Role::Buyer)?;
            match state.status {
                S::AwaitingPayment => Ok(S::AwaitingPayment),
                _ => Err(StepRefused::WrongStatus),
            }
        }
        A::Cancel => {
            party(Role::Buyer)?;
            match state.status {
                S::AwaitingPayment => Ok(S::Canceled),
                _ => Err(StepRefused::WrongStatus),
            }
        }
        A::SubmitRequirements => {
            party(Role::Buyer)?;
            match state.status {
                S::AwaitingRequirements => Ok(S::InProgress),
                _ => Err(StepRefused::WrongStatus),
            }
        }
        A::RemindRequirements => {
            party(Role::Seller)?;
            match state.status {
                S::AwaitingRequirements => Ok(S::AwaitingRequirements),
                _ => Err(StepRefused::WrongStatus),
            }
        }
        A::SkipRequirements => {
            party(Role::Seller)?;
            match state.status {
                S::AwaitingRequirements => Ok(S::InProgress),
                _ => Err(StepRefused::WrongStatus),
            }
        }
        A::LinkTask => {
            party(Role::Seller)?;
            match state.status {
                S::AwaitingPayment | S::Canceled | S::Refunded => Err(StepRefused::WrongStatus),
                status => Ok(status),
            }
        }
        A::Deliver => {
            party(Role::Seller)?;
            match state.status {
                // A new delivery while one is under review replaces it and
                // restarts the review window (legacy re-deliver).
                S::InProgress | S::InRevision | S::Delivered => Ok(S::Delivered),
                _ => Err(StepRefused::WrongStatus),
            }
        }
        A::RequestRevision => {
            party(Role::Buyer)?;
            match state.status {
                S::Delivered if revisions_left(state) => Ok(S::InRevision),
                S::Delivered => Err(StepRefused::NoRevisionsLeft),
                _ => Err(StepRefused::WrongStatus),
            }
        }
        A::RequestExtension => {
            party(Role::Seller)?;
            match state.status {
                S::InProgress | S::InRevision => Ok(state.status),
                _ => Err(StepRefused::WrongStatus),
            }
        }
        A::DecideExtension => {
            party(Role::Buyer)?;
            match state.status {
                S::InProgress | S::InRevision | S::Delivered => Ok(state.status),
                _ => Err(StepRefused::WrongStatus),
            }
        }
        A::Accept => {
            party(Role::Buyer)?;
            match state.status {
                S::Delivered => Ok(S::Complete),
                _ => Err(StepRefused::WrongStatus),
            }
        }
    }
}

/// Every step `role` may take now; the order page shows only these.
pub fn allowed(state: OrderState, role: Role) -> Vec<Action> {
    [
        Action::Pay,
        Action::SubmitRequirements,
        Action::Message,
        Action::Deliver,
        Action::RequestRevision,
        Action::Accept,
        Action::Cancel,
        Action::LinkTask,
        Action::RemindRequirements,
        Action::SkipRequirements,
        Action::RequestExtension,
        Action::DecideExtension,
    ]
    .into_iter()
    .filter(|action| step(state, role, *action).is_ok())
    .collect()
}

/// Extra-word pricing of a package.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WordPricing {
    /// Words the base price covers.
    pub included_words: u32,
    /// Extra words are charged in steps of this many (or part of it).
    pub words_per_increment: u32,
    /// Price of one step.
    pub price_per_increment_cents: i64,
}

/// One package of a listing, as stored.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Package {
    /// Stable key.
    pub key: String,
    /// Name the buyer sees.
    pub title: String,
    /// Base price.
    pub price_cents: i64,
    /// Days to deliver after payment.
    #[serde(default)]
    pub delivery_days: i32,
    /// Revisions included; `None` (no count saved): unlimited, as legacy.
    #[serde(default)]
    pub revision_count: Option<i32>,
    /// Extra-word pricing; `None`: a flat price.
    #[serde(default)]
    pub word_pricing: Option<WordPricing>,
}

/// Why a price cannot be given.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum PriceError {
    /// The package has no price.
    #[error("package has no price")]
    NoPrice,
    /// More words than anyone writes for one video.
    #[error("too many words")]
    TooManyWords,
}

/// The most words one order may be priced for.
pub const MAX_WORDS: u32 = 20_000;

/// The price of `package` for a script of `words` words: the base price, plus
/// one step per started `words_per_increment` beyond the included words.
pub fn price_cents(package: &Package, words: u32) -> Result<i64, PriceError> {
    if package.price_cents <= 0 {
        return Err(PriceError::NoPrice);
    }
    if words > MAX_WORDS {
        return Err(PriceError::TooManyWords);
    }
    let Some(pricing) = package.word_pricing else {
        return Ok(package.price_cents);
    };
    let extra = words.saturating_sub(pricing.included_words);
    if extra == 0 || pricing.words_per_increment == 0 {
        return Ok(package.price_cents);
    }
    let steps = i64::from(extra.div_ceil(pricing.words_per_increment));
    Ok(package.price_cents + steps * pricing.price_per_increment_cents.max(0))
}

/// `12345` cents as PayPal's `"123.45"`.
pub fn cents_to_amount(cents: i64) -> String {
    format!("{}.{:02}", cents / 100, cents % 100)
}

/// PayPal's `"123.45"` (or `"123"`, `"123.4"`) as cents; `None` for anything else.
pub fn amount_to_cents(amount: &str) -> Option<i64> {
    let (whole, fraction) = match amount.split_once('.') {
        Some((whole, fraction)) => (whole, fraction),
        None => (amount, ""),
    };
    if whole.is_empty()
        || !whole.bytes().all(|b| b.is_ascii_digit())
        || fraction.len() > 2
        || !fraction.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let whole: i64 = whole.parse().ok()?;
    let fraction: i64 = match fraction.len() {
        0 => 0,
        1 => fraction.parse::<i64>().ok()? * 10,
        _ => fraction.parse().ok()?,
    };
    whole.checked_mul(100)?.checked_add(fraction)
}

/// A PayPal checkout order's status.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PayPalOrderStatus {
    /// Created, not yet approved.
    Created,
    /// Saved for later.
    Saved,
    /// The buyer approved it; it can be captured.
    Approved,
    /// Voided.
    Voided,
    /// Captured.
    Completed,
    /// PayPal needs the buyer to do something first.
    PayerActionRequired,
}

impl PayPalOrderStatus {
    /// PayPal's name.
    pub fn parse(value: &str) -> Option<Self> {
        Some(match value {
            "CREATED" => Self::Created,
            "SAVED" => Self::Saved,
            "APPROVED" => Self::Approved,
            "VOIDED" => Self::Voided,
            "COMPLETED" => Self::Completed,
            "PAYER_ACTION_REQUIRED" => Self::PayerActionRequired,
            _ => return None,
        })
    }
}

/// One capture of a PayPal order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CaptureFacts {
    /// The capture id.
    pub id: String,
    /// `COMPLETED`, `PENDING`, `DECLINED`, ...
    pub status: String,
    /// Captured amount in cents.
    pub amount_cents: i64,
    /// Captured currency.
    pub currency: String,
}

/// What PayPal says about a checkout order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PayPalOrderFacts {
    /// PayPal's order id.
    pub id: String,
    /// Its status.
    pub status: PayPalOrderStatus,
    /// The purchase unit's `custom_id`: our order id.
    pub custom_id: Option<String>,
    /// The purchase unit's amount in cents.
    pub amount_cents: i64,
    /// The purchase unit's currency.
    pub currency: String,
    /// Its captures.
    pub captures: Vec<CaptureFacts>,
    /// Where the buyer approves it, while PayPal still offers that.
    pub approve_url: Option<String>,
}

impl PayPalOrderFacts {
    /// Whether PayPal holds or has taken the buyer's money for it: a
    /// capture in any state (a PENDING one settles later), or a completed
    /// order. Such an order is never cancelled here.
    pub fn money_taken(&self) -> bool {
        self.status == PayPalOrderStatus::Completed || !self.captures.is_empty()
    }
}

/// The order a capture is checked against.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Expected<'a> {
    /// Our order id (sent to PayPal as `custom_id`).
    pub order_id: &'a str,
    /// The PayPal order id we stored for it.
    pub paypal_order_id: &'a str,
    /// The price.
    pub amount_cents: i64,
    /// The currency.
    pub currency: &'a str,
}

/// Why PayPal's answer does not prove payment of this order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum NotPaid {
    /// PayPal's order is a different one, or was made for another order.
    #[error("paypal order belongs to another order")]
    WrongOrder,
    /// The amount or currency differs from the order's price.
    #[error("paypal amount differs from the order")]
    WrongAmount,
    /// Not captured (yet).
    #[error("not captured")]
    NotCaptured,
}

/// The completed capture that pays `expected`, or why there is none. Payment
/// counts only when PayPal's order is the one we stored, names our order as its
/// `custom_id`, is for exactly the price and currency, and holds a COMPLETED
/// capture of exactly that amount.
pub fn paid_capture<'f>(
    expected: &Expected<'_>,
    facts: &'f PayPalOrderFacts,
) -> Result<&'f CaptureFacts, NotPaid> {
    if facts.id != expected.paypal_order_id || facts.custom_id.as_deref() != Some(expected.order_id)
    {
        return Err(NotPaid::WrongOrder);
    }
    if facts.amount_cents != expected.amount_cents || facts.currency != expected.currency {
        return Err(NotPaid::WrongAmount);
    }
    let completed = facts
        .captures
        .iter()
        .find(|capture| capture.status == "COMPLETED")
        .ok_or(NotPaid::NotCaptured)?;
    if completed.amount_cents != expected.amount_cents || completed.currency != expected.currency {
        return Err(NotPaid::WrongAmount);
    }
    Ok(completed)
}

/// Whether PayPal returned the money of capture `capture_id`: the capture is
/// fully refunded or reversed. `None` when the order has no such capture.
/// A partial refund leaves the order as it is.
pub fn capture_refunded(facts: &PayPalOrderFacts, capture_id: &str) -> Option<bool> {
    facts
        .captures
        .iter()
        .find(|capture| capture.id == capture_id)
        .map(|capture| matches!(capture.status.as_str(), "REFUNDED" | "REVERSED"))
}

/// Where an order paid now goes: straight to work when the buyer already
/// sent a brief, otherwise it waits on the requirements (no clock yet).
pub fn status_after_payment(brief: &str) -> OrderStatus {
    if brief.trim().is_empty() {
        OrderStatus::AwaitingRequirements
    } else {
        OrderStatus::InProgress
    }
}

/// The old site's workflow state as a V2 status (one-time import).
pub fn status_from_legacy(state: &str) -> Option<OrderStatus> {
    Some(match state {
        "AWAITING_REQUIREMENTS" => OrderStatus::AwaitingRequirements,
        "READY" | "IN_PROGRESS" => OrderStatus::InProgress,
        "IN_REVIEW" => OrderStatus::Delivered,
        "IN_REVISION" => OrderStatus::InRevision,
        "COMPLETE" => OrderStatus::Complete,
        "CANCELED" => OrderStatus::Canceled,
        _ => return None,
    })
}

/// One step of the automatic brief reminders the buyer gets while a paid
/// order waits on its requirements (legacy `brief-reminders.ts`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum BriefReminderStep {
    /// A day after payment.
    Day1,
    /// Three days after payment.
    Day3,
    /// A week after payment.
    Day7,
}

impl BriefReminderStep {
    /// The steps in order, each with its delay after payment.
    pub const ALL: [(Self, chrono::TimeDelta); 3] = [
        (Self::Day1, chrono::TimeDelta::hours(24)),
        (Self::Day3, chrono::TimeDelta::hours(72)),
        (Self::Day7, chrono::TimeDelta::days(7)),
    ];

    /// The notice key it is recorded under (legacy keys).
    pub fn key(self) -> &'static str {
        match self {
            Self::Day1 => "brief-reminder:24h",
            Self::Day3 => "brief-reminder:72h",
            Self::Day7 => "brief-reminder:7d",
        }
    }
}

/// The seller is alerted once this long after payment without a brief.
pub const SELLER_BRIEF_ALERT_AFTER: chrono::TimeDelta = chrono::TimeDelta::hours(72);

/// The notice key of that seller alert.
pub const SELLER_BRIEF_ALERT_KEY: &str = "brief-missing:72h";

/// The notice key of the seller's own "Send reminder".
pub const MANUAL_REMINDER_KEY: &str = "requirements-reminder";

/// Orders paid longer ago than this are never reminded (no burst of old
/// orders when reminders start).
pub const BRIEF_REMINDER_LOOKBACK: chrono::TimeDelta = chrono::TimeDelta::days(9);

/// A paid order still without its brief this long after payment is canceled
/// by legacy (O2); here only when switched on.
pub const NO_BRIEF_CANCEL_AFTER: chrono::TimeDelta = chrono::TimeDelta::days(14);

/// The one buyer step due now: the latest whose time has come. An order seen
/// late gets only that step, never a burst of the earlier ones; nothing after
/// [`BRIEF_REMINDER_LOOKBACK`].
pub fn due_brief_reminder(
    paid_at: chrono::DateTime<chrono::Utc>,
    now: chrono::DateTime<chrono::Utc>,
) -> Option<BriefReminderStep> {
    let age = now - paid_at;
    if age > BRIEF_REMINDER_LOOKBACK {
        return None;
    }
    BriefReminderStep::ALL
        .iter()
        .rev()
        .find(|(_, after)| age >= *after)
        .map(|(step, _)| *step)
}

/// Whether the seller's one alert about a missing brief is due.
pub fn seller_brief_alert_due(
    paid_at: chrono::DateTime<chrono::Utc>,
    now: chrono::DateTime<chrono::Utc>,
) -> bool {
    let age = now - paid_at;
    age >= SELLER_BRIEF_ALERT_AFTER && age <= BRIEF_REMINDER_LOOKBACK
}

/// A notice: what a notification and its email say.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoticeCopy {
    /// Title (also the email subject).
    pub title: String,
    /// One or two sentences.
    pub body: String,
}

/// The order facts the copy names.
#[derive(Debug, Clone, Copy)]
pub struct NoticeFacts<'a> {
    /// The listing's title.
    pub listing: &'a str,
    /// The package's delivery days.
    pub delivery_days: i32,
    /// The buyer's shown name.
    pub buyer_name: &'a str,
    /// The price, as legacy shows it ("$150.00").
    pub amount: &'a str,
    /// "listing · package · 1,200 words · $150.00" (legacy summary).
    pub summary: &'a str,
}

fn delivery_due(days: i32) -> String {
    if days > 0 {
        format!(
            " Delivery is due {days} day{} after your brief arrives.",
            if days == 1 { "" } else { "s" }
        )
    } else {
        String::new()
    }
}

/// The buyer's automatic reminder (legacy copy).
pub fn brief_reminder_copy(step: BriefReminderStep, facts: NoticeFacts<'_>) -> NoticeCopy {
    let listing = facts.listing;
    let due = delivery_due(facts.delivery_days);
    match step {
        BriefReminderStep::Day1 => NoticeCopy {
            title: format!("Send your brief for {listing}"),
            body: format!("Your order is paid. Work starts as soon as your brief arrives.{due}"),
        },
        BriefReminderStep::Day3 => NoticeCopy {
            title: format!("Your order is waiting for your brief: {listing}"),
            body: format!(
                "It has been 3 days since you paid. Send your brief so work can start.{due}"
            ),
        },
        BriefReminderStep::Day7 => NoticeCopy {
            title: format!("Still waiting for your brief: {listing}"),
            body: format!(
                "It has been a week since you paid and work has not started. Send your brief, or reply in the order chat if you need help.{due}"
            ),
        },
    }
}

/// The seller's one alert at 72 hours (legacy copy).
pub fn seller_brief_alert_copy(facts: NoticeFacts<'_>) -> NoticeCopy {
    let buyer = match facts.buyer_name.trim() {
        "" => "The buyer",
        name => name,
    };
    NoticeCopy {
        title: format!("No brief after 3 days: {}", facts.summary),
        body: format!(
            "{buyer} paid {} 3 days ago and has not sent the brief. They have been reminded; a message in the order chat may help.",
            facts.amount
        ),
    }
}

/// The seller's "Send reminder": the message in the order chat (legacy copy).
pub const MANUAL_REMINDER_MESSAGE: &str =
    "Please send your requirements so I can start this order.";

/// The buyer's notification for the seller's "Send reminder".
pub fn manual_reminder_copy() -> NoticeCopy {
    NoticeCopy {
        title: "Requirements reminder".to_owned(),
        body: MANUAL_REMINDER_MESSAGE.to_owned(),
    }
}

/// Legacy's order summary: "listing · package · 1,200 words · $150.00".
pub fn notice_summary(listing: &str, package: &str, words: Option<i32>, amount: &str) -> String {
    let listing: String = listing.chars().take(120).collect();
    let words = words
        .filter(|words| *words > 0)
        .map(|words| format!("{} words", thousands(words)));
    [
        Some(listing),
        Some(package.to_owned()).filter(|p| !p.is_empty()),
        words,
        Some(amount.to_owned()),
    ]
    .into_iter()
    .flatten()
    .collect::<Vec<_>>()
    .join(" · ")
}

/// Cents as legacy shows them: "$150.00".
pub fn notice_amount(cents: i64) -> String {
    format!("${}", cents_to_amount(cents))
}

fn thousands(n: i32) -> String {
    let digits = n.unsigned_abs().to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    if n < 0 { format!("-{out}") } else { out }
}

/// How a timed sweep that changes orders runs (one env switch per sweep):
/// unset or anything else is off; `dry` reports what it would do and writes
/// nothing; `true` acts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SweepMode {
    /// Does nothing.
    Off,
    /// Reads and reports; writes and sends nothing.
    DryRun,
    /// Acts.
    On,
}

impl SweepMode {
    /// Read a switch value: `true` on, `dry` dry run, anything else off.
    pub fn parse(value: Option<&str>) -> Self {
        match value.map(str::trim) {
            Some("true") => Self::On,
            Some("dry") => Self::DryRun,
            _ => Self::Off,
        }
    }
}

/// Legacy `DEFAULT_AUTO_COMPLETE_AFTER_DAYS`: a delivery left alone this many
/// days completes on its own.
pub const DEFAULT_AUTO_COMPLETE_AFTER_DAYS: i64 = 3;

/// Review window length from `AUTO_COMPLETE_AFTER_DAYS`: an integer 1-30,
/// otherwise the default 3 days (legacy `quew-review-policy.ts`).
pub fn review_window(days: Option<&str>) -> chrono::Duration {
    let days = days
        .and_then(|value| value.trim().parse::<i64>().ok())
        .filter(|days| (1..=30).contains(days))
        .unwrap_or(DEFAULT_AUTO_COMPLETE_AFTER_DAYS);
    chrono::Duration::days(days)
}

/// When the latest delivery completes on its own.
pub fn review_due(
    delivered_at: chrono::DateTime<chrono::Utc>,
    window: chrono::Duration,
) -> chrono::DateTime<chrono::Utc> {
    delivered_at + window
}

/// The day-before reminder goes out once the window has 24 hours or less
/// left, and only while it is still open.
pub fn auto_complete_reminder_due(
    review_due: chrono::DateTime<chrono::Utc>,
    now: chrono::DateTime<chrono::Utc>,
) -> bool {
    now < review_due && review_due - now <= chrono::Duration::hours(24)
}

/// A window that ended more than this long before the sweep completes
/// quietly: no notices (legacy `AUTO_COMPLETION_NOTIFY_WITHIN_MS`).
pub const AUTO_COMPLETE_NOTIFY_WITHIN: chrono::Duration = chrono::Duration::hours(24);

/// Notice key of the day-before reminder for one delivery.
pub fn auto_complete_reminder_key(delivered_at: chrono::DateTime<chrono::Utc>) -> String {
    format!("auto-complete-tomorrow:{}", delivered_at.timestamp())
}

/// The buyer's reminder the day before (legacy copy).
pub fn auto_complete_reminder_copy(listing: &str) -> NoticeCopy {
    NoticeCopy {
        title: "Completes automatically tomorrow".to_owned(),
        body: format!(
            "{listing} completes automatically tomorrow. Review it or request a revision."
        ),
    }
}

/// Both sides, once the window ended (legacy copy).
pub fn auto_completed_copy(listing: &str) -> NoticeCopy {
    NoticeCopy {
        title: "Delivery completed automatically".to_owned(),
        body: format!("{listing} was completed automatically."),
    }
}

/// The thread line an automatic completion leaves (legacy event reason).
pub fn auto_completed_note(window: chrono::Duration) -> String {
    let days = window.num_days();
    format!(
        "Completed automatically {days} day{} after delivery.",
        if days == 1 { "" } else { "s" }
    )
}

/// A request for more time answers itself after this long: accepted
/// (legacy `EXTENSION_ANSWER_WINDOW_MS`, rule O8).
pub const EXTENSION_ANSWER_WINDOW: chrono::Duration = chrono::Duration::hours(48);

/// Longest reason kept with a request for more time.
pub const EXTENSION_REASON_MAX: usize = 300;

/// How a request for more time ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExtensionOutcome {
    /// The buyer accepted; the new date applies.
    Accepted,
    /// The buyer declined; the date stays.
    Declined,
    /// No answer within 48 hours: accepted by the site.
    AutoAccepted,
}

impl ExtensionOutcome {
    /// Stored name.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Accepted => "accepted",
            Self::Declined => "declined",
            Self::AutoAccepted => "auto_accepted",
        }
    }

    /// From the stored name.
    pub fn parse(value: &str) -> Option<Self> {
        Some(match value {
            "accepted" => Self::Accepted,
            "declined" => Self::Declined,
            "auto_accepted" => Self::AutoAccepted,
            _ => return None,
        })
    }
}

fn utc_date(at: chrono::DateTime<chrono::Utc>) -> String {
    at.format("%b %-d, %Y, %-I:%M %p UTC").to_string()
}

/// The buyer's notice of a request for more time (legacy copy).
pub fn extension_requested_copy(
    proposed: chrono::DateTime<chrono::Utc>,
    reason: &str,
) -> NoticeCopy {
    let reason: String = reason.trim().chars().take(EXTENSION_REASON_MAX).collect();
    let reason = if reason.is_empty() {
        String::new()
    } else {
        format!(" Reason: {reason}")
    };
    NoticeCopy {
        title: "The seller asked for more time".to_owned(),
        body: format!(
            "New delivery date requested: {}.{reason} Accept or decline it on the order page; with no answer within 48 hours it is accepted.",
            utc_date(proposed)
        ),
    }
}

/// The seller's notice of a declined request (legacy copy).
pub fn extension_declined_copy() -> NoticeCopy {
    NoticeCopy {
        title: "The buyer declined the new delivery date".to_owned(),
        body: "The original delivery date stays. Open the order to see it.".to_owned(),
    }
}
