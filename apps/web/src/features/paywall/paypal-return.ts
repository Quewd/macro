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
  try {
    const result = await sync({ subscriptionId: paypalSubscriptionId(search) });
    return (result as { active?: boolean } | undefined)?.active
      ? 'active'
      : 'unconfirmed';
  } catch (error) {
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

/** What to tell the buyer back from PayPal; nothing for a Stripe return. */
export function paypalReturnNotice(
  outcome: PayPalReturn,
  terms: PayPalReturnTerms
): PayPalReturnNotice | undefined {
  const name = boughtPlanName(terms.plan);
  return match(outcome)
    .with(
      'active',
      (): PayPalReturnNotice => ({
        tone: 'success',
        text: terms.trial
          ? `You're on ${name}. Your 30-day free trial has started.`
          : `You're on ${name}.`,
      })
    )
    .with(
      'duplicate',
      (): PayPalReturnNotice => ({
        tone: 'alert',
        text: 'You already have a plan. The second payment was cancelled and refunded.',
      })
    )
    .with(
      'unconfirmed',
      (): PayPalReturnNotice => ({
        tone: 'alert',
        text: 'We could not confirm your payment yet. Billing will update shortly.',
      })
    )
    .with('not-paypal', () => undefined)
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
