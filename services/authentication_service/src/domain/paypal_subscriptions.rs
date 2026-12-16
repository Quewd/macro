//! What a PayPal subscription's state means for its subscriber. Pure: the
//! PayPal billing service (`crate::service::paypal_billing`) carries the
//! decisions out. PayPal is the payment provider for personal plans when it
//! is configured; the decisions mirror the Stripe personal-plan consumer
//! (`crate::domain::stripe_consumers`): live grants the plan's tier, ended
//! or failing revokes it.

use chrono::{DateTime, Utc};
use roles_and_permissions::domain::model::{ProductTier, SubscriptionStatus as RoleStatus};
use teams::domain::model::{BillingCadence, SeatPlan};

#[cfg(test)]
mod test;

/// A PayPal subscription's status (`/v1/billing/subscriptions` `status`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PayPalStatus {
    /// Created; the buyer has not approved it yet.
    ApprovalPending,
    /// Approved, not yet active.
    Approved,
    /// Active, including its free trial cycle.
    Active,
    /// Suspended, usually after failed payments.
    Suspended,
    /// Cancelled by the buyer or by us.
    Cancelled,
    /// Ran out of billing cycles.
    Expired,
}

impl PayPalStatus {
    /// Parses PayPal's status string.
    pub fn parse(status: &str) -> Option<Self> {
        Some(match status {
            "APPROVAL_PENDING" => Self::ApprovalPending,
            "APPROVED" => Self::Approved,
            "ACTIVE" => Self::Active,
            "SUSPENDED" => Self::Suspended,
            "CANCELLED" => Self::Cancelled,
            "EXPIRED" => Self::Expired,
            _ => return None,
        })
    }

    /// PayPal's status string.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ApprovalPending => "APPROVAL_PENDING",
            Self::Approved => "APPROVED",
            Self::Active => "ACTIVE",
            Self::Suspended => "SUSPENDED",
            Self::Cancelled => "CANCELLED",
            Self::Expired => "EXPIRED",
        }
    }

    /// The buyer approved it at some point: it counts as a subscription the
    /// customer has had (so no second introductory trial).
    pub fn started(self) -> bool {
        matches!(
            self,
            Self::Active | Self::Suspended | Self::Cancelled | Self::Expired
        )
    }
}

/// The configured PayPal billing plan ids (`P-...`) behind each paid plan.
/// Blank values count as unset.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PayPalPlans {
    /// Premium, monthly, with the 30-day free trial cycle first
    /// (`PAYPAL_PLAN_PREMIUM_TRIAL`).
    pub premium_trial: String,
    /// Premium, monthly, billed from day one (`PAYPAL_PLAN_PREMIUM_MONTHLY`).
    pub premium_monthly: String,
    /// Business, monthly (`PAYPAL_PLAN_BUSINESS_MONTHLY`).
    pub business_monthly: Option<String>,
    /// Business, annual (`PAYPAL_PLAN_BUSINESS_YEARLY`).
    pub business_yearly: Option<String>,
    /// Max, monthly (`PAYPAL_PLAN_MAX_MONTHLY`).
    pub max_monthly: Option<String>,
    /// Max, annual (`PAYPAL_PLAN_MAX_YEARLY`).
    pub max_yearly: Option<String>,
}

/// One configured PayPal plan: what it sells and whether it starts with the trial.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlanTerms {
    /// The seat plan it grants.
    pub plan: SeatPlan,
    /// How often it bills.
    pub interval: BillingCadence,
    /// It starts with the introductory trial cycle.
    pub trial: bool,
}

impl PlanTerms {
    /// Staff-facing name, e.g. "Premium monthly (trial)".
    pub fn name(&self) -> String {
        let plan = match self.plan {
            SeatPlan::Premium => "Premium",
            SeatPlan::Business => "Business",
            SeatPlan::Max => "Max",
        };
        let interval = match self.interval {
            BillingCadence::Day => "daily",
            BillingCadence::Week => "weekly",
            BillingCadence::Month => "monthly",
            BillingCadence::Year => "annual",
        };
        let trial = if self.trial { " (trial)" } else { "" };
        format!("{plan} {interval}{trial}")
    }
}

impl PayPalPlans {
    fn set(id: &Option<String>) -> Option<&str> {
        id.as_deref().map(str::trim).filter(|id| !id.is_empty())
    }

    fn entries(&self) -> Vec<(&str, PlanTerms)> {
        let terms = |plan, interval, trial| PlanTerms {
            plan,
            interval,
            trial,
        };
        let mut entries = vec![
            (
                self.premium_trial.trim(),
                terms(SeatPlan::Premium, BillingCadence::Month, true),
            ),
            (
                self.premium_monthly.trim(),
                terms(SeatPlan::Premium, BillingCadence::Month, false),
            ),
        ];
        let optional = [
            (
                &self.business_monthly,
                SeatPlan::Business,
                BillingCadence::Month,
            ),
            (
                &self.business_yearly,
                SeatPlan::Business,
                BillingCadence::Year,
            ),
            (&self.max_monthly, SeatPlan::Max, BillingCadence::Month),
            (&self.max_yearly, SeatPlan::Max, BillingCadence::Year),
        ];
        for (id, plan, interval) in optional {
            if let Some(id) = Self::set(id) {
                entries.push((id, terms(plan, interval, false)));
            }
        }
        entries.retain(|(id, _)| !id.is_empty());
        entries
    }

    /// The PayPal plan id that sells `plan` at `interval`, with or without
    /// the introductory trial. `None` when that combination is not sold.
    pub fn plan_id(&self, plan: SeatPlan, interval: BillingCadence, trial: bool) -> Option<&str> {
        self.entries().into_iter().find_map(|(id, terms)| {
            (terms.plan == plan && terms.interval == interval && terms.trial == trial).then_some(id)
        })
    }

    /// Whether every checkout of `plan` has a PayPal plan behind it: monthly,
    /// and annual where the plan has an annual price.
    pub fn sells(&self, plan: SeatPlan) -> bool {
        let at = |interval| self.plan_id(plan, interval, false).is_some();
        at(BillingCadence::Month) && (plan == SeatPlan::Premium || at(BillingCadence::Year))
    }

    /// Every configured plan id with a staff-facing name such as
    /// "Premium monthly (trial)" or "Business annual".
    pub fn names(&self) -> Vec<(String, String)> {
        self.entries()
            .into_iter()
            .map(|(id, terms)| (id.to_owned(), terms.name()))
            .collect()
    }

    /// What a PayPal plan id sells; `None` for an id we never configured.
    pub fn terms(&self, plan_id: &str) -> Option<PlanTerms> {
        self.entries()
            .into_iter()
            .find_map(|(id, terms)| (id == plan_id).then_some(terms))
    }
}

/// PayPal's facts about one subscription, read back from PayPal itself
/// (never from a webhook body or a return URL).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PayPalSubscriptionFacts {
    /// `I-...`.
    pub id: String,
    /// The billing plan, `P-...`.
    pub plan_id: String,
    /// The account we created it for (`custom_id`).
    pub custom_id: Option<String>,
    /// Its status.
    pub status: PayPalStatus,
    /// When billing starts or started.
    pub start_time: Option<DateTime<Utc>>,
    /// The next charge; the end of the current (trial or paid) period. PayPal
    /// drops it once the subscription is cancelled.
    pub next_billing_time: Option<DateTime<Utc>>,
    /// Units billed each cycle: seats for a team, else 1.
    pub quantity: u32,
}

/// What we already stored for this subscription.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredSubscription {
    /// `I-...`.
    pub id: String,
    /// The account it belongs to (`"User".id`), fixed when it was created.
    pub user_id: String,
    /// Its billing plan, `P-...`.
    pub plan_id: String,
    /// Its last known status.
    pub status: PayPalStatus,
    /// Its last known end of period, kept after a cancel drops it at PayPal.
    pub next_billing_time: Option<DateTime<Utc>>,
    /// Access lasts until this, after a cancel.
    pub access_until: Option<DateTime<Utc>>,
    /// The payer's `macro_user` id, sent to PayPal as `custom_id` (never
    /// the email).
    pub payer: uuid::Uuid,
    /// Bought by a team owner for the team's seats. Stays set when the team
    /// is deleted (`team_id` becomes `None`): then it pays for nothing.
    pub for_team: bool,
    /// The team whose seats it pays for, while that team exists.
    pub team_id: Option<uuid::Uuid>,
    /// Units billed: one per seat for a team, else 1.
    pub quantity: u32,
    /// Cancelled as a second charge or a second trial: every payment PayPal
    /// takes for it is refunded.
    pub duplicate: bool,
}

impl StoredSubscription {
    /// Live, or cancelled but still within what was paid for at `now`.
    pub fn is_live(&self, now: DateTime<Utc>) -> bool {
        match self.status {
            PayPalStatus::Active | PayPalStatus::Suspended => true,
            PayPalStatus::Cancelled => self.access_until.is_some_and(|until| until > now),
            _ => false,
        }
    }

    /// Whether starting `other` alongside this one would make the same
    /// account pay twice: the same team's seats, or anything the same
    /// account pays for (its plan, or a team seat that includes its own).
    pub fn would_double_pay(&self, other: &StoredSubscription) -> bool {
        self.user_id == other.user_id || self.same_scope(other)
    }

    /// Whether `other` pays for the same thing: the same team's seats, or
    /// the same account's personal plan.
    pub fn same_scope(&self, other: &StoredSubscription) -> bool {
        match (self.for_team, other.for_team) {
            (true, true) => self.team_id.is_some() && self.team_id == other.team_id,
            (false, false) => self.user_id == other.user_id,
            _ => false,
        }
    }
}

/// The subscription does not belong to the account it was matched to, or
/// sells a plan we never configured. Nothing is granted.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum Refusal {
    /// Its `custom_id` is not the account we created it for.
    #[error("paypal subscription {0} belongs to another account")]
    WrongOwner(String),
    /// Its plan is none of the configured PayPal plans.
    #[error("paypal subscription {0} has no configured plan")]
    UnknownPlan(String),
    /// A second subscription for something already paid for, or a second
    /// trial: it was cancelled at PayPal instead of granted.
    #[error("paypal subscription {0} duplicates a live subscription or a used trial")]
    Duplicate(String),
}

/// What a subscription's current state does to its subscriber.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Decision {
    /// Not approved yet: grant and revoke nothing.
    Ignore,
    /// Live (paid or in its trial): grant the plan's tier.
    Grant {
        /// The tier the plan grants.
        tier: ProductTier,
        /// This is the first time it became live with the trial plan: the
        /// account has now used its introductory trial.
        started_trial: bool,
    },
    /// Cancelled, but the period already paid for (or the trial) has not
    /// ended: keep access until then, and revoke at `until`.
    KeepUntil {
        /// The tier the plan grants.
        tier: ProductTier,
        /// End of the period.
        until: DateTime<Utc>,
    },
    /// Ended or failing: revoke the plan's tier.
    Revoke {
        /// Why access ends.
        status: RoleStatus,
        /// The tier the plan grants.
        tier: ProductTier,
    },
}

/// The account a subscription belongs to: the one we stored when we created
/// it, whose payer id PayPal must echo back as `custom_id`.
pub fn owner<'a>(
    facts: &PayPalSubscriptionFacts,
    stored: &'a StoredSubscription,
) -> Result<&'a str, Refusal> {
    match facts.custom_id.as_deref() {
        Some(custom) if custom == stored.payer.to_string() => Ok(&stored.user_id),
        _ => Err(Refusal::WrongOwner(facts.id.clone())),
    }
}

/// Decides what `facts` (read back from PayPal at `now`) does to its
/// subscriber, given what we stored before.
pub fn decide(
    facts: &PayPalSubscriptionFacts,
    stored: Option<&StoredSubscription>,
    plans: &PayPalPlans,
    now: DateTime<Utc>,
) -> Result<Decision, Refusal> {
    let terms = plans
        .terms(&facts.plan_id)
        .ok_or_else(|| Refusal::UnknownPlan(facts.id.clone()))?;
    let tier = terms.plan.product_tier();
    Ok(match facts.status {
        PayPalStatus::ApprovalPending | PayPalStatus::Approved => Decision::Ignore,
        PayPalStatus::Active => Decision::Grant {
            tier,
            started_trial: terms.trial && !stored.is_some_and(|stored| stored.status.started()),
        },
        PayPalStatus::Suspended => Decision::Revoke {
            status: RoleStatus::PastDue,
            tier,
        },
        PayPalStatus::Cancelled => match access_until(facts, stored).filter(|until| *until > now) {
            Some(until) => Decision::KeepUntil { tier, until },
            None => Decision::Revoke {
                status: RoleStatus::Canceled,
                tier,
            },
        },
        PayPalStatus::Expired => Decision::Revoke {
            status: RoleStatus::Canceled,
            tier,
        },
    })
}

/// Where a cancelled subscription's access ends: the period it was in when it
/// was cancelled. PayPal drops `next_billing_time` on cancel, so the stored
/// one counts; an already recorded end never moves later.
pub fn access_until(
    facts: &PayPalSubscriptionFacts,
    stored: Option<&StoredSubscription>,
) -> Option<DateTime<Utc>> {
    if let Some(until) = stored.and_then(|stored| stored.access_until) {
        return Some(until);
    }
    facts
        .next_billing_time
        .or_else(|| stored.and_then(|stored| stored.next_billing_time))
}

/// The end of the trial, while the subscription is still in it: a trial plan
/// whose first charge has not come yet.
pub fn trial_end(
    facts: &PayPalSubscriptionFacts,
    plans: &PayPalPlans,
    now: DateTime<Utc>,
) -> Option<DateTime<Utc>> {
    let terms = plans.terms(&facts.plan_id)?;
    if !terms.trial || facts.status != PayPalStatus::Active {
        return None;
    }
    let start = facts.start_time?;
    let end = start
        + chrono::Duration::days(i64::from(
            crate::service::subscription_checkout::ONBOARDING_TRIAL_DAYS,
        ));
    (now < end).then_some(end)
}

/// Whether an account's stored subscriptions block a new checkout (one is
/// live or still within its paid period) and whether it has had one before
/// (no second trial).
pub fn history(
    rows: &[StoredSubscription],
    now: DateTime<Utc>,
) -> crate::service::subscription_checkout::SubscriptionHistory {
    crate::service::subscription_checkout::SubscriptionHistory {
        has_existing_subscription: rows.iter().any(|row| row.is_live(now)),
        has_previous_subscription: rows.iter().any(|row| row.status.started()),
    }
}
