import { describe, expect, it } from 'vitest';
import {
  buyingMode,
  creditProduct,
  planProduct,
  proofFor,
  type StoreConfig,
} from './policy';

const config: StoreConfig = {
  enabled: true,
  accountToken: 'tok',
  products: [
    { id: 'p.m', kind: 'plan', tier: 'premium', interval: 'month' },
    { id: 'b.m', kind: 'plan', tier: 'business', interval: 'month' },
    { id: 'b.y', kind: 'plan', tier: 'business', interval: 'year' },
    { id: 'c.10', kind: 'credits', creditsCents: 1000 },
  ],
};

describe('buyingMode', () => {
  it('keeps web checkout off the phone apps, whatever the server says', () => {
    expect(buyingMode('ios', config)).toBe('store');
    expect(buyingMode('android', config)).toBe('store');
    expect(buyingMode('ios', undefined)).toBe('store-unavailable');
    expect(buyingMode('ios', { ...config, enabled: false })).toBe(
      'store-unavailable'
    );
    expect(buyingMode(undefined, config)).toBe('web');
  });
});

describe('products', () => {
  it('picks a plan by tier and interval', () => {
    expect(planProduct(config, 'business', 'year')?.id).toBe('b.y');
    expect(planProduct(config, 'premium', 'month')?.id).toBe('p.m');
    expect(planProduct(config, 'premium', 'year')).toBeUndefined();
  });
  it('picks a credit pack by amount', () => {
    expect(creditProduct(config, 1000)?.id).toBe('c.10');
    expect(creditProduct(config, 5)).toBeUndefined();
  });
});

describe('proofFor', () => {
  it('sends the signed transaction on iOS and the token on Android', () => {
    expect(
      proofFor('ios', { productId: 'p', jwsRepresentation: 'jws' })
    ).toEqual({ platform: 'apple', signedTransaction: 'jws' });
    expect(proofFor('android', { productId: 'p', purchaseToken: 't' })).toEqual(
      { platform: 'google', productId: 'p', purchaseToken: 't' }
    );
  });
  it('sends nothing for a pending, cancelled or empty purchase', () => {
    expect(
      proofFor('ios', {
        productId: 'p',
        jwsRepresentation: 'j',
        purchaseState: 2,
      })
    ).toBeUndefined();
    expect(
      proofFor('android', {
        productId: 'p',
        purchaseToken: 't',
        purchaseState: 1,
      })
    ).toBeUndefined();
    expect(proofFor('ios', { productId: 'p' })).toBeUndefined();
  });
});
