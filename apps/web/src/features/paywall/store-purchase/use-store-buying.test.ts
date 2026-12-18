import { ThrownResultError } from '@core/util/result';
import { createRoot } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  config: {
    isPending: false,
    isLoadingError: false,
    data: undefined as unknown,
  },
  verify: vi.fn(),
  buyProduct: vi.fn(),
}));

vi.mock('@queries/auth', () => ({
  useStoreConfigQuery: () => mocks.config,
  useVerifyStorePurchaseMutation: () => ({
    isPending: false,
    mutateAsync: mocks.verify,
  }),
  useRestoreStorePurchasesMutation: () => ({
    isPending: false,
    mutateAsync: vi.fn(),
  }),
}));
vi.mock('./bridge', () => ({
  storePlatform: () => 'android',
  buyProduct: mocks.buyProduct,
  heldPurchases: vi.fn(),
  StorePurchaseError: class extends Error {
    constructor(
      readonly kind: string,
      message: string
    ) {
      super(message);
    }
  },
}));

import { useStoreBuying } from './use-store-buying';

const products = [
  { id: 'p.credits.1000', kind: 'credits', creditsCents: 1000 },
] as const;

function buying() {
  return createRoot(() => useStoreBuying());
}

describe('buying credits in a phone app', () => {
  beforeEach(() => {
    mocks.verify.mockReset();
    mocks.buyProduct.mockReset();
    mocks.buyProduct.mockResolvedValue({
      productId: 'p.credits.1000',
      purchaseToken: 'tok',
      purchaseState: 0,
    });
  });

  it('asks for a plan first, before the store sheet opens, on a free account', async () => {
    mocks.config.data = {
      enabled: true,
      accountToken: 'a',
      canBuyCredits: false,
      products,
    };
    expect(await buying().buyCredits(1000)).toBe('needs_plan');
    expect(mocks.buyProduct).not.toHaveBeenCalled();
  });

  it('reports needs_plan when the server refuses the purchase for no plan', async () => {
    mocks.config.data = {
      enabled: true,
      accountToken: 'a',
      canBuyCredits: true,
      products,
    };
    mocks.verify.mockRejectedValue(
      new ThrownResultError([
        { code: 'PAID_PLAN_REQUIRED', message: 'A paid plan is required' },
      ])
    );
    expect(await buying().buyCredits(1000)).toBe('needs_plan');
  });

  it('books a pack on a paid account', async () => {
    mocks.config.data = {
      enabled: true,
      accountToken: 'a',
      canBuyCredits: true,
      products,
    };
    mocks.verify.mockResolvedValue({ result: 'credits_granted' });
    expect(await buying().buyCredits(1000)).toBe('bought');
  });
});
