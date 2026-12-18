//! What a purchase made inside the phone apps (Apple In-App Purchase, Google
//! Play Billing) means for its buyer. Pure: `crate::service::store_billing`
//! carries the decisions out, after the store's own payload has been verified.
//!
//! The rules mirror PayPal's (`crate::domain::paypal_subscriptions`): a live
//! plan grants its tier, an ended or refunded one revokes it, and a purchase
//! that does not belong to the account it was matched to grants nothing.

use chrono::{DateTime, Utc};
use roles_and_permissions::domain::model::{ProductTier, SubscriptionStatus as RoleStatus};
use serde::Deserialize;
use uuid::Uuid;

#[cfg(test)]
mod test;

/// The store a purchase came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Platform {
    /// Apple In-App Purchase (StoreKit 2).
    Apple,
    /// Google Play Billing.
    Google,
}

impl Platform {
    /// The stored and wire name.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Apple => "apple",
            Self::Google => "google",
        }
    }

    /// Parses the stored or wire name.
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "apple" => Some(Self::Apple),
            "google" => Some(Self::Google),
            _ => None,
        }
    }
}

/// Whether the store processed the purchase with real money.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Environment {
    /// A real purchase.
    Production,
    /// A test purchase (App Review, sandbox testers, licence testers).
    Sandbox,
}

impl Environment {
    /// The stored name.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Production => "production",
            Self::Sandbox => "sandbox",
        }
    }
}

/// What buying one product gives.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProductKind {
    /// An auto-renewing plan: while live, the tier.
    Plan(ProductTier),
    /// A consumable pack: this many customer cents of wallet credit, once.
    Credits(u32),
}

/// The products on sale, from configuration (ids and prices are Eric's).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct StoreProducts {
    products: Vec<(String, ProductKind)>,
    /// How each plan product renews, for the app to pick by interval.
    intervals: Vec<(String, &'static str)>,
}

#[derive(Debug, Deserialize)]
struct ProductConfig {
    id: String,
    kind: String,
    tier: Option<String>,
    cents: Option<u32>,
    interval: Option<String>,
}

/// The product configuration is unusable.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum ProductsError {
    /// Not the expected JSON.
    #[error("store products are not valid json")]
    Json,
    /// An entry names an unknown kind or tier, or lacks its amount.
    #[error("store product {0} is not a plan with a paid tier or a pack with cents")]
    Entry(String),
    /// Two entries share an id.
    #[error("store product {0} is listed twice")]
    Duplicate(String),
}

impl StoreProducts {
    /// Parses `[{"id":"..","kind":"plan","tier":"premium","interval":"month"},
    /// {"id":"..","kind":"credits","cents":1000}]`.
    pub fn from_json(json: &str) -> Result<Self, ProductsError> {
        let entries: Vec<ProductConfig> =
            serde_json::from_str(json).map_err(|_| ProductsError::Json)?;
        let mut products: Vec<(String, ProductKind)> = Vec::new();
        let mut intervals: Vec<(String, &'static str)> = Vec::new();
        for entry in entries {
            let id = entry.id.trim().to_owned();
            let kind = match (entry.kind.as_str(), entry.tier.as_deref(), entry.cents) {
                ("plan", Some("premium"), _) => ProductKind::Plan(ProductTier::Opus),
                ("plan", Some("business"), _) => ProductKind::Plan(ProductTier::Business),
                ("plan", Some("max"), _) => ProductKind::Plan(ProductTier::Max),
                ("credits", _, Some(cents)) if cents > 0 => ProductKind::Credits(cents),
                _ => return Err(ProductsError::Entry(id)),
            };
            if id.is_empty() {
                return Err(ProductsError::Entry(id));
            }
            if products.iter().any(|(existing, _)| *existing == id) {
                return Err(ProductsError::Duplicate(id));
            }
            match (kind, entry.interval.as_deref()) {
                (ProductKind::Plan(_), Some("month")) => intervals.push((id.clone(), "month")),
                (ProductKind::Plan(_), Some("year")) => intervals.push((id.clone(), "year")),
                (ProductKind::Plan(_), None) => intervals.push((id.clone(), "month")),
                (ProductKind::Credits(_), None) => {}
                _ => return Err(ProductsError::Entry(id)),
            }
            products.push((id, kind));
        }
        Ok(Self {
            products,
            intervals,
        })
    }

    /// What `product_id` gives; `None` for an id never configured.
    pub fn kind(&self, product_id: &str) -> Option<ProductKind> {
        self.products
            .iter()
            .find_map(|(id, kind)| (id == product_id).then_some(*kind))
    }

    /// Every configured product id and what it gives.
    pub fn all(&self) -> &[(String, ProductKind)] {
        &self.products
    }

    /// How a plan product renews: `month` (the default) or `year`.
    pub fn interval(&self, product_id: &str) -> Option<&'static str> {
        self.intervals
            .iter()
            .find_map(|(id, interval)| (id == product_id).then_some(*interval))
    }
}

/// The state of a purchase as the store reports it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StoreState {
    /// Bought, not yet paid or confirmed (Play pending purchases, Ask to Buy).
    Pending,
    /// Live: paid, within its period.
    Active,
    /// Billing retry: the store still keeps access for a grace period.
    Grace,
    /// Not renewed, or the billing retry gave up.
    Expired,
    /// Taken back by the store for cause (Apple REVOKE, Family Sharing removal).
    Revoked,
    /// Refunded to the buyer.
    Refunded,
}

impl StoreState {
    /// The stored name.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Active => "active",
            Self::Grace => "grace",
            Self::Expired => "expired",
            Self::Revoked => "revoked",
            Self::Refunded => "refunded",
        }
    }

    /// Parses the stored name.
    pub fn parse(value: &str) -> Option<Self> {
        Some(match value {
            "pending" => Self::Pending,
            "active" => Self::Active,
            "grace" => Self::Grace,
            "expired" => Self::Expired,
            "revoked" => Self::Revoked,
            "refunded" => Self::Refunded,
            _ => return None,
        })
    }
}

/// The store's facts about one purchase, taken only from a payload the store
/// signed (Apple JWS) or from the store's own API (Google): never from the
/// app, a webhook body or a return URL.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PurchaseFacts {
    /// The store.
    pub platform: Platform,
    /// Apple `originalTransactionId` / Google purchase token: one lineage.
    pub store_ref: String,
    /// This transaction (Apple `transactionId`; Google order id or token);
    /// a pack's credits are booked once per transaction.
    pub transaction_id: String,
    /// The product bought.
    pub product_id: String,
    /// Apple `appAccountToken` / Google `obfuscatedExternalAccountId`: the
    /// `macro_user.id` the app passed at purchase.
    pub account_token: Option<String>,
    /// Real or test money.
    pub environment: Environment,
    /// The store's state.
    pub state: StoreState,
    /// A free-trial or introductory offer period.
    pub trial: bool,
    /// End of the paid or trial period.
    pub expires_at: Option<DateTime<Utc>>,
    /// When the store says this is true (signedDate, event time).
    pub event_at: DateTime<Utc>,
}

/// What we already stored for this lineage.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredPurchase {
    /// Our id for the row.
    pub id: Uuid,
    /// The store.
    pub platform: Platform,
    /// Lineage key.
    pub store_ref: String,
    /// The account it belongs to (`"User".id`), fixed at the first sight.
    pub user_id: String,
    /// The `macro_user.id` of that account (the account token).
    pub payer: Uuid,
    /// The product bought.
    pub product_id: String,
    /// Last applied state.
    pub state: StoreState,
    /// Last known end of period.
    pub expires_at: Option<DateTime<Utc>>,
    /// Time of the newest event applied.
    pub last_event_at: DateTime<Utc>,
    /// The pack's credits were booked.
    pub credits_granted: bool,
    /// The pack's credits were taken back.
    pub credits_reversed: bool,
    /// The lineage started with a trial.
    pub trial: bool,
}

impl StoredPurchase {
    /// Live (or in grace) at `now`.
    pub fn is_live(&self, now: DateTime<Utc>) -> bool {
        match self.state {
            StoreState::Active | StoreState::Grace => {
                self.expires_at.is_none_or(|until| until > now)
            }
            _ => false,
        }
    }
}

/// Nothing is granted for this purchase.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum Refusal {
    /// The purchase carries another account's token, or none.
    #[error("store purchase {0} belongs to another account")]
    WrongOwner(String),
    /// The product is none of the configured ones.
    #[error("store product {0} is not configured")]
    UnknownProduct(String),
    /// The lineage already belongs to another account.
    #[error("store purchase {0} is already linked to another account")]
    AlreadyLinked(String),
    /// A sandbox purchase while sandbox purchases are not accepted.
    #[error("sandbox purchases are not accepted")]
    Sandbox,
    /// Wallet credits pay out only on a paid plan.
    #[error("a paid plan is required to hold credits")]
    PlanRequired,
}

/// Whether `facts` is a live plan, which grants rather than revokes.
fn is_grant(facts: &PurchaseFacts, now: DateTime<Utc>) -> bool {
    matches!(facts.state, StoreState::Active | StoreState::Grace)
        && facts.expires_at.is_none_or(|until| until > now)
}

/// What a purchase does to its buyer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Decision {
    /// Nothing to change (pending, or an older event than one already applied).
    Ignore,
    /// Live: grant the plan's tier.
    Grant {
        /// The tier.
        tier: ProductTier,
        /// The plan started with a trial the account has not used before.
        started_trial: bool,
    },
    /// Ended or taken back: revoke the plan's tier.
    Revoke {
        /// Why access ends.
        status: RoleStatus,
        /// The tier.
        tier: ProductTier,
    },
    /// Book a pack's credits, once.
    GrantCredits {
        /// Ledger entry id derived from the transaction.
        ledger_id: Uuid,
        /// Customer cents.
        cents: u32,
    },
    /// Take a refunded pack's credits back, once.
    ReverseCredits {
        /// Ledger entry id derived from the transaction.
        ledger_id: Uuid,
        /// Customer cents.
        cents: u32,
    },
}

const NAMESPACE: Uuid = Uuid::from_u128(0x7c1b_5e0a_9d3f_4a68_8e21_51a0_c0de_0001);

/// The wallet ledger entry id for a transaction (`grant`) or its refund
/// (`reversal`): the same transaction always yields the same id, so the
/// ledger's own uniqueness stops a replay.
pub fn ledger_id(platform: Platform, transaction_id: &str, reversal: bool) -> Uuid {
    let name = format!(
        "{}:{}:{}",
        platform.as_str(),
        if reversal { "refund" } else { "grant" },
        transaction_id
    );
    Uuid::new_v5(&NAMESPACE, name.as_bytes())
}

/// The account that made the purchase must be the caller: the token the app
/// passed at purchase time is the caller's `macro_user.id`. No token, or
/// another one, is a refusal.
pub fn check_owner(facts: &PurchaseFacts, payer: Uuid) -> Result<(), Refusal> {
    match facts.account_token.as_deref().map(str::parse::<Uuid>) {
        Some(Ok(token)) if token == payer => Ok(()),
        _ => Err(Refusal::WrongOwner(facts.store_ref.clone())),
    }
}

/// Decides what `facts` (verified, read at `now`) does to the account it is
/// stored for.
///
/// `has_trialed`: the account already used an introductory trial (any
/// provider). `stored`: the lineage's row before this event.
pub fn decide(
    facts: &PurchaseFacts,
    stored: Option<&StoredPurchase>,
    products: &StoreProducts,
    has_trialed: bool,
    now: DateTime<Utc>,
) -> Result<Decision, Refusal> {
    let kind = products
        .kind(&facts.product_id)
        .ok_or_else(|| Refusal::UnknownProduct(facts.product_id.clone()))?;
    // An older event than one already applied is recorded, never applied:
    // notifications arrive out of order and are redelivered.
    if stored.is_some_and(|stored| facts.event_at < stored.last_event_at) {
        return Ok(Decision::Ignore);
    }
    // Only a lineage that holds access can take it away: restoring expired
    // history, or an event for a purchase that never granted, changes nothing.
    let holds_access =
        stored.is_some_and(|stored| matches!(stored.state, StoreState::Active | StoreState::Grace));
    Ok(match kind {
        ProductKind::Plan(_) if !holds_access && !is_grant(facts, now) => Decision::Ignore,
        ProductKind::Plan(tier) => match facts.state {
            StoreState::Pending => Decision::Ignore,
            StoreState::Active | StoreState::Grace => {
                if facts.expires_at.is_some_and(|until| until <= now) {
                    Decision::Revoke {
                        status: RoleStatus::Canceled,
                        tier,
                    }
                } else {
                    Decision::Grant {
                        tier,
                        started_trial: facts.trial
                            && !has_trialed
                            && !stored.is_some_and(|stored| stored.trial),
                    }
                }
            }
            StoreState::Expired => Decision::Revoke {
                status: RoleStatus::Canceled,
                tier,
            },
            StoreState::Revoked | StoreState::Refunded => Decision::Revoke {
                status: RoleStatus::Canceled,
                tier,
            },
        },
        ProductKind::Credits(cents) => match facts.state {
            StoreState::Pending | StoreState::Expired => Decision::Ignore,
            StoreState::Active | StoreState::Grace => {
                if stored.is_some_and(|stored| stored.credits_granted) {
                    Decision::Ignore
                } else {
                    Decision::GrantCredits {
                        ledger_id: ledger_id(facts.platform, &facts.transaction_id, false),
                        cents,
                    }
                }
            }
            StoreState::Revoked | StoreState::Refunded => {
                // Only credits we booked can be taken back, and only once.
                if stored.is_some_and(|stored| stored.credits_granted && !stored.credits_reversed) {
                    Decision::ReverseCredits {
                        ledger_id: ledger_id(facts.platform, &facts.transaction_id, true),
                        cents,
                    }
                } else {
                    Decision::Ignore
                }
            }
        },
    })
}
