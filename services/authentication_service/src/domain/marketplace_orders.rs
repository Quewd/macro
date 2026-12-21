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

/// The order facts a step depends on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OrderState {
    /// Where it is.
    pub status: OrderStatus,
    /// Revisions the package includes.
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
                S::InProgress | S::InRevision => Ok(S::Delivered),
                _ => Err(StepRefused::WrongStatus),
            }
        }
        A::RequestRevision => {
            party(Role::Buyer)?;
            match state.status {
                S::Delivered if state.revisions_used < state.revisions_allowed => Ok(S::InRevision),
                S::Delivered => Err(StepRefused::NoRevisionsLeft),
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
    /// Revisions included.
    #[serde(default)]
    pub revision_count: i32,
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
