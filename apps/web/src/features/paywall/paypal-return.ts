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

export async function syncPayPalReturn(
  sync: (args: { subscriptionId?: string }) => Promise<unknown>,
  search: string
): Promise<void> {
  try {
    await sync({ subscriptionId: paypalSubscriptionId(search) });
  } catch {
    // Not billed through PayPal, or PayPal is slow: license polling decides.
  }
}
