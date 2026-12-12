import { describe, expect, it } from 'vitest';
import {
  countWords,
  formatMoney,
  paypalReturn,
  priceCents,
  sortOrders,
} from './orders-model';

const BASIC = {
  includedWords: 150,
  wordsPerIncrement: 25,
  pricePerIncrementCents: 2_500,
};

describe('priceCents', () => {
  it('matches the server for the listing example', () => {
    expect(priceCents(15_000, 400, BASIC)).toBe(40_000);
    expect(priceCents(15_000, 151, BASIC)).toBe(17_500);
    expect(priceCents(15_000, 175, BASIC)).toBe(17_500);
    expect(priceCents(15_000, 150, BASIC)).toBe(15_000);
    expect(priceCents(15_000, 0, BASIC)).toBe(15_000);
  });

  it('is the base price without word pricing', () => {
    expect(priceCents(9_900, 5_000, null)).toBe(9_900);
  });
});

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
