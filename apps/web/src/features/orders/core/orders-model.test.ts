import { describe, expect, it } from 'vitest';
import {
  confirmPollMs,
  countWords,
  formatMoney,
  isOpen,
  orderErrorKey,
  paypalReturn,
  sortOrders,
} from './orders-model';

describe('formatMoney', () => {
  it('drops zero cents', () => {
    expect(formatMoney(40_000, 'USD', 'en-US')).toBe('$400');
    expect(formatMoney(1_250, 'USD', 'en-US')).toBe('$12.50');
  });
});

describe('countWords', () => {
  it('counts whitespace-separated words', () => {
    expect(countWords('  one two\nthree ')).toBe(3);
    expect(countWords('')).toBe(0);
  });
});

describe('sortOrders', () => {
  it('puts open orders first, newest first', () => {
    const sorted = sortOrders([
      { status: 'complete' as const, createdAt: '2026-12-10' },
      { status: 'in_progress' as const, createdAt: '2026-12-01' },
      { status: 'delivered' as const, createdAt: '2026-12-05' },
    ]);
    expect(sorted.map((order) => order.createdAt)).toEqual([
      '2026-12-05',
      '2026-12-01',
      '2026-12-10',
    ]);
  });
});

describe('paypalReturn', () => {
  it('reads only return and cancel', () => {
    expect(paypalReturn('?paypal=return&token=X')).toBe('return');
    expect(paypalReturn('?paypal=cancel')).toBe('cancel');
    expect(paypalReturn('?paypal=other')).toBeNull();
    expect(paypalReturn('')).toBeNull();
  });
});

describe('orderErrorKey', () => {
  it('names why an order request failed', () => {
    expect(orderErrorKey({ code: 'CONFLICT', message: 'x' })).toBe(
      'error_changed'
    );
    expect(orderErrorKey([{ code: 'NOT_FOUND', message: 'x' }])).toBe(
      'error_notFound'
    );
    expect(
      orderErrorKey({ code: 'HTTP_ERROR', message: 'HTTP error! status: 400' })
    ).toBe('error_invalid');
    expect(
      orderErrorKey({ code: 'HTTP_ERROR', message: 'HTTP error! status: 502' })
    ).toBe('error_paypal');
    expect(orderErrorKey(new Error('offline'))).toBe('actionFailed');
    expect(orderErrorKey(undefined)).toBe('actionFailed');
  });
});

describe('confirmPollMs', () => {
  it('rereads only an unpaid order the buyer just paid for', () => {
    expect(confirmPollMs('awaiting_payment', true)).toBe(3_000);
    expect(confirmPollMs('awaiting_payment', false)).toBe(false);
    expect(confirmPollMs('in_progress', true)).toBe(false);
    expect(confirmPollMs(undefined, true)).toBe(false);
  });
});

describe('isOpen', () => {
  it('treats refunded like the other final statuses', () => {
    expect(isOpen('refunded')).toBe(false);
    expect(isOpen('in_progress')).toBe(true);
  });
});
