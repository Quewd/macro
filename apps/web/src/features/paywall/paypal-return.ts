import { t } from '@app/lib/i18n';
import { thrownResultErrorHasCode } from '@core/util/result';
import { match } from 'ts-pattern';
import { type PaidPlanTier, PLAN_BY_TIER } from './plans';

/**
 * PayPal returns the buyer to our success URL with `subscription_id` added.
 * Applying it right away means the plan does not wait on PayPal's webhook.
 * Without the id (the desktop app waiting while checkout ran in the system
 * browser) the server syncs the caller's subscriptions awaiting approval.
 * With Stripe billing the call answers 404 and changes nothing.
 */
export function paypalSubscriptionId(search: string): string | undefined {
  const id = new URLSearchParams(search).get('subscription_id');
  return id && /^I-[A-Z0-9]+$/.test(id) ? id : undefined;
}

/**
 * What the return sync found: the plan applied, a second checkout refused
 * (the server cancels it and refunds what it took), not confirmed yet, or
 * not a PayPal account at all (Stripe).
 */
export type PayPalReturn =
  | 'active'
  | 'duplicate'
  | 'unconfirmed'
  | 'not-paypal';

export async function syncPayPalReturn(
  sync: (args: { subscriptionId?: string }) => Promise<unknown>,
  search: string
): Promise<PayPalReturn> {
  const subscriptionId = paypalSubscriptionId(search);
  try {
    const result = await sync({ subscriptionId });
    if ((result as { active?: boolean } | undefined)?.active) return 'active';
    // No PayPal id and nothing pending applied: a Stripe return (the server
    // answers `active: false` when it has nothing to sync).
    return subscriptionId ? 'unconfirmed' : 'not-paypal';
  } catch (error) {
    if (!subscriptionId) return 'not-paypal';
    // 403: a duplicate of a live subscription or a used trial.
    if (thrownResultErrorHasCode(error, 'FORBIDDEN')) return 'duplicate';
    if (thrownResultErrorHasCode(error, 'NOT_FOUND')) return 'not-paypal';
    // PayPal is slow: license polling decides.
    return 'unconfirmed';
  }
}

export type PayPalReturnNotice = {
  tone: 'success' | 'alert';
  text: string;
};

/** The return URL's `trial` flag and `type` (the tier bought). */
export type PayPalReturnTerms = { trial: boolean; plan?: string | null };

function boughtPlanName(plan: string | null | undefined): string {
  return plan === 'business' || plan === 'max'
    ? PLAN_BY_TIER[plan].name
    : PLAN_BY_TIER.premium.name;
}

/** What to tell the buyer back from a checkout, PayPal or Stripe. */
export function paypalReturnNotice(
  outcome: PayPalReturn,
  terms: PayPalReturnTerms
): PayPalReturnNotice {
  const plan = boughtPlanName(terms.plan);
  return match(outcome)
    .with(
      'active',
      (): PayPalReturnNotice => ({
        tone: 'success',
        text: terms.trial
          ? t('settingsBilling.returnTrial', { plan })
          : t('settingsBilling.returnActive', { plan }),
      })
    )
    .with(
      'duplicate',
      (): PayPalReturnNotice => ({
        tone: 'alert',
        // A refused trial took no payment; a refused paid checkout is
        // cancelled and refunded by the server.
        text: terms.trial
          ? t('settingsBilling.returnTrialUsed')
          : t('settingsBilling.returnDuplicate'),
      })
    )
    .with(
      'unconfirmed',
      (): PayPalReturnNotice => ({
        tone: 'alert',
        text: t('settingsBilling.returnUnconfirmed'),
      })
    )
    .with(
      'not-paypal',
      (): PayPalReturnNotice => ({
        tone: 'success',
        text: t('settingsBilling.returnActivated'),
      })
    )
    .exhaustive();
}

/**
 * The query a checkout return carries to Billing (ours, plus PayPal's
 * `subscription_id`). The settings route keeps these, or the router drops
 * them before Billing reads them.
 */
export const CHECKOUT_RETURN_SEARCH = [
  'subscriptionSuccess',
  'subscriptionCancel',
  'type',
  'trial',
  'subscription_id',
] as const;

/** Both legs of a checkout started in Settings > Billing return there. */
export function billingReturnUrls(
  origin: string,
  plan: PaidPlanTier,
  trial: boolean
): { successUrl: string; cancelUrl: string } {
  const billing = `${origin}/app/settings/billing`;
  return {
    successUrl: `${billing}?subscriptionSuccess=true&type=${plan}${trial ? '&trial=true' : ''}`,
    cancelUrl: `${billing}?subscriptionCancel=true`,
  };
}
