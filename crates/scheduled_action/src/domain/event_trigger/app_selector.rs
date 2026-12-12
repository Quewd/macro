//! Which events from a user's connected apps a routine watches: items its
//! owner's connection shows new or changed (polling), or that the vendor
//! pushed to a webhook registered for that owner.

use quewd_user_id::user_id::MacroUserIdStr;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;

pub const MAX_APP_KINDS: usize = 32;
/// The Stripe events a routine can watch: the ones Stripe's webhook is
/// registered for (`connectors::app_webhooks::STRIPE_EVENTS`, kept equal by
/// a test in the agent harness).
pub const STRIPE_KINDS: &[&str] = &[
    "charge.dispute.created",
    "charge.failed",
    "charge.refunded",
    "charge.succeeded",
    "checkout.session.completed",
    "customer.created",
    "customer.subscription.created",
    "customer.subscription.deleted",
    "customer.subscription.updated",
    "invoice.paid",
    "invoice.payment_failed",
    "payment_intent.payment_failed",
    "payment_intent.succeeded",
    "payout.paid",
];
const MAX_NAME_CHARS: usize = 64;

/// Something that happened in one user's connected app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppEventReceived {
    /// Whose connection saw it, or whose webhook it came to. Only their
    /// routines take it.
    pub owner: MacroUserIdStr<'static>,
    /// The app's catalog slug, such as `linear`.
    pub app: String,
    /// `created` or `updated` for polled items; the vendor's event type,
    /// such as `charge.succeeded`, for pushed ones.
    pub kind: String,
    /// The item's id in the app.
    pub item_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// When the app says the item last changed, as it wrote it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    /// The item as the app returned it; absent when too large to carry.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payload: Option<Value>,
}

/// Narrows an `app` filter to one app and, optionally, some event kinds.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "AppSelectorInput", into = "AppSelectorInput")]
pub struct AppSelector {
    app: String,
    kinds: Vec<String>,
}

/// Which app events match.
#[derive(Debug, Clone, Default, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schema(as = AppSelector)]
pub struct AppSelectorInput {
    /// The connected app's slug, such as `linear`, `notion` or `stripe`.
    pub app: String,
    /// Event kinds: `created` and `updated` for items, or a vendor event
    /// type such as `charge.succeeded`; any when empty.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub kinds: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum AppSelectorError {
    #[error(
        "an app is named by its slug, and event kinds are 1 to 64 lowercase letters, digits, '.', '_' or '-', at most 32"
    )]
    Names,
    #[error("Stripe routines can watch only these events: {}", STRIPE_KINDS.join(", "))]
    StripeKind,
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= MAX_NAME_CHARS
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '_' | '-' | '.'))
}

/// An event a selector could match: its app and kind are names, and it
/// names its item.
pub(super) fn valid_event(event: &AppEventReceived) -> bool {
    valid_name(&event.app) && valid_name(&event.kind) && !event.item_id.is_empty()
}

impl TryFrom<AppSelectorInput> for AppSelector {
    type Error = AppSelectorError;

    fn try_from(input: AppSelectorInput) -> Result<Self, Self::Error> {
        let mut kinds = input.kinds;
        if !valid_name(&input.app)
            || kinds.len() > MAX_APP_KINDS
            || !kinds.iter().all(|kind| valid_name(kind))
        {
            return Err(AppSelectorError::Names);
        }
        if input.app == "stripe" && !kinds.iter().all(|kind| STRIPE_KINDS.contains(&kind.as_str())) {
            return Err(AppSelectorError::StripeKind);
        }
        kinds.sort_unstable();
        kinds.dedup();
        Ok(Self {
            app: input.app,
            kinds,
        })
    }
}

impl From<AppSelector> for AppSelectorInput {
    fn from(selector: AppSelector) -> Self {
        Self {
            app: selector.app,
            kinds: selector.kinds,
        }
    }
}

impl AppSelector {
    pub fn app(&self) -> &str {
        &self.app
    }

    pub fn kinds(&self) -> &[String] {
        &self.kinds
    }

    pub fn accepts(&self, event: &AppEventReceived) -> bool {
        self.app == event.app && (self.kinds.is_empty() || self.kinds.contains(&event.kind))
    }
}
