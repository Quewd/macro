import { ThrownResultError } from '@core/util/result';
import { describe, expect, it, vi } from 'vitest';
import {
  billingReturnUrls,
  CHECKOUT_RETURN_SEARCH,
  paypalReturnNotice,
  paypalSubscriptionId,
  syncPayPalReturn,
} from './paypal-return';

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
    const sync = vi.fn().mockRejectedValue(new Error('network'));
    await expect(syncPayPalReturn(sync, '')).resolves.toBe('unconfirmed');
  });

  it('tells an applied, a refused duplicate and a Stripe return apart', async () => {
    const failing = (code: string) =>
      vi
        .fn()
        .mockRejectedValue(new ThrownResultError([{ code, message: code }]));
    expect(
      await syncPayPalReturn(vi.fn().mockResolvedValue({ active: true }), '')
    ).toBe('active');
    expect(
      await syncPayPalReturn(vi.fn().mockResolvedValue({ active: false }), '')
    ).toBe('unconfirmed');
    expect(await syncPayPalReturn(failing('FORBIDDEN'), '')).toBe('duplicate');
    expect(await syncPayPalReturn(failing('NOT_FOUND'), '')).toBe('not-paypal');
  });
});

describe('paypal return notice', () => {
  it('confirms Premium, naming the trial when the checkout was one', () => {
    expect(
      paypalReturnNotice('active', { trial: true, plan: 'premium' })
    ).toEqual({
      tone: 'success',
      text: "You're on Premium. Your 30-day free trial has started.",
    });
    expect(
      paypalReturnNotice('active', { trial: false, plan: 'premium' })
    ).toEqual({
      tone: 'success',
      text: "You're on Premium.",
    });
  });

  it('names the plan that was bought', () => {
    expect(
      paypalReturnNotice('active', { trial: false, plan: 'max' })?.text
    ).toBe("You're on Max.");
    expect(
      paypalReturnNotice('active', { trial: false, plan: null })?.text
    ).toBe("You're on Premium.");
  });

  it('tells the buyer a second payment was refunded', () => {
    expect(
      paypalReturnNotice('duplicate', { trial: false, plan: 'max' })
    ).toEqual({
      tone: 'alert',
      text: 'You already have a plan. The second payment was cancelled and refunded.',
    });
  });

  it('says so when the payment is not confirmed yet, and stays quiet for Stripe', () => {
    expect(paypalReturnNotice('unconfirmed', { trial: false })?.text).toBe(
      'We could not confirm your payment yet. Billing will update shortly.'
    );
    expect(paypalReturnNotice('not-paypal', { trial: false })).toBeUndefined();
  });
});

describe('billing return urls', () => {
  it('returns a Billing checkout to Billing, marking a trial', () => {
    expect(billingReturnUrls('https://q.app', 'premium', true)).toEqual({
      successUrl:
        'https://q.app/app/settings/billing?subscriptionSuccess=true&type=premium&trial=true',
      cancelUrl: 'https://q.app/app/settings/billing?subscriptionCancel=true',
    });
    expect(billingReturnUrls('https://q.app', 'max', false).successUrl).toBe(
      'https://q.app/app/settings/billing?subscriptionSuccess=true&type=max'
    );
  });
});

describe('checkout return search', () => {
  it('names every key a Billing return carries, PayPal subscription id included', () => {
    const { successUrl, cancelUrl } = billingReturnUrls(
      'https://q.app',
      'premium',
      true
    );
    const keys = [successUrl, cancelUrl].flatMap((url) => [
      ...new URL(url).searchParams.keys(),
    ]);
    for (const key of [...keys, 'subscription_id']) {
      expect(CHECKOUT_RETURN_SEARCH).toContain(key);
    }
  });
});
