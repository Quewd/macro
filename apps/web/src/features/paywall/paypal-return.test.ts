import { describe, expect, it, vi } from 'vitest';
import { paypalSubscriptionId, syncPayPalReturn } from './paypal-return';

describe('paypal return', () => {
  it('reads the subscription PayPal appended to the return URL', () => {
    expect(
      paypalSubscriptionId(
        '?subscriptionSuccess=true&subscription_id=I-ABC123&ba_token=BA-1&token=X'
      )
    ).toBe('I-ABC123');
  });

  it('ignores a missing or malformed id', () => {
    expect(paypalSubscriptionId('?subscriptionSuccess=true')).toBeUndefined();
    expect(paypalSubscriptionId('?subscription_id=../x')).toBeUndefined();
  });

  it('syncs the named subscription, or pending ones without an id', async () => {
    const sync = vi.fn().mockResolvedValue({});
    await syncPayPalReturn(sync, '?subscription_id=I-ABC123');
    await syncPayPalReturn(sync, '?subscriptionSuccess=true');
    expect(sync.mock.calls).toEqual([
      [{ subscriptionId: 'I-ABC123' }],
      [{ subscriptionId: undefined }],
    ]);
  });

  it('never throws, so license polling still runs', async () => {
    const sync = vi.fn().mockRejectedValue(new Error('404'));
    await expect(syncPayPalReturn(sync, '')).resolves.toBeUndefined();
  });
});
