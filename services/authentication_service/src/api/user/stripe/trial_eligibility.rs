//! Authenticated, read-only introductory trial eligibility.

use axum::{Json, extract::State};
use quewd_authorization::{QuewdAuthorizationExtractor, UserOrInternal};
use model::response::ErrorResponse;

use super::StripeOperationError;
use crate::api::context::{ApiContext, AuthorizationService};
use crate::service::subscription_checkout::TrialEligibility;

/// Read the caller's eligibility; checkout revalidates before granting a trial.
#[utoipa::path(
    get,
    path = "/user/stripe/trial_eligibility",
    operation_id = "get_trial_eligibility",
    responses(
        (status = 200, body = TrialEligibility),
        (status = 400, body = ErrorResponse),
        (status = 401, body = ErrorResponse),
        (status = 500, body = ErrorResponse),
    )
)]
#[tracing::instrument(skip_all, err)]
pub async fn trial_eligibility(
    State(ctx): State<ApiContext>,
    user: QuewdAuthorizationExtractor<AuthorizationService, UserOrInternal>,
) -> Result<Json<TrialEligibility>, StripeOperationError> {
    let user = &user.authorization.user.macro_user_id;
    Ok(Json(match &ctx.paypal {
        Some(paypal) => paypal.checkout.trial_eligibility(user).await?,
        None => offer_without_paypal(),
    }))
}

/// Payment is PayPal: without it configured there is no offer to make, and
/// Stripe, which holds no Quewd customers, is never asked.
fn offer_without_paypal() -> TrialEligibility {
    TrialEligibility {
        eligible: false,
        existing_subscription: false,
    }
}

#[cfg(test)]
mod test {
    use super::*;

    /// Payment is PayPal. Without it configured the offer check fell back to
    /// Stripe, which answered 400 "no stripe id" and Billing showed
    /// "Couldn't confirm your Premium offer". It now answers: no offer.
    #[test]
    fn without_paypal_no_offer_is_made_and_stripe_is_not_asked() {
        let answer = serde_json::to_value(offer_without_paypal()).unwrap();
        assert_eq!(
            answer,
            serde_json::json!({ "eligible": false, "existingSubscription": false })
        );
    }
}
