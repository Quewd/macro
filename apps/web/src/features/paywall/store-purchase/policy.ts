import type { BillingInterval } from '@service-auth/generated/schemas/billingInterval';
import type { PaidPlanTier } from '../plans';

/** One product the server sells through the app stores. */
export type StoreProduct = {
  id: string;
  kind: 'plan' | 'credits';
  tier?: PaidPlanTier;
  interval?: BillingInterval;
  creditsCents?: number;
};

/** What `GET /user/store/config` answers. */
export type StoreConfig = {
  enabled: boolean;
  /** False on a free account: credit packs need a plan first. */
  canBuyCredits?: boolean;
  accountToken?: string;
  products: StoreProduct[];
};

export type StorePlatform = 'ios' | 'android';

/** The proof the server verifies; shapes match `POST /user/store/verify`. */
export type StoreProof =
  | { platform: 'apple'; signedTransaction: string }
  | { platform: 'google'; productId: string; purchaseToken: string };

/** The fields of the plugin's `Purchase` this app reads. */
export type PluginPurchase = {
  productId: string;
  purchaseToken?: string;
  /** 0 purchased, 1 canceled, 2 pending. */
  purchaseState?: number;
  jwsRepresentation?: string;
};

const PURCHASED = 0;

/**
 * How purchases work on this surface. A phone app buys only through its
 * store (App Review forbids a web checkout for digital goods); every other
 * surface keeps the web payment path.
 */
export type BuyingMode = 'web' | 'store' | 'store-unavailable';

export function buyingMode(
  platform: StorePlatform | undefined,
  config: StoreConfig | undefined
): BuyingMode {
  if (!platform) return 'web';
  return config?.enabled ? 'store' : 'store-unavailable';
}

/** The store product for a plan at an interval, if the server sells it. */
export function planProduct(
  config: StoreConfig,
  tier: PaidPlanTier,
  interval: BillingInterval
): StoreProduct | undefined {
  return config.products.find(
    (p) =>
      p.kind === 'plan' &&
      p.tier === tier &&
      (p.interval ?? 'month') === interval
  );
}

/** The store product for a credit pack of exactly `cents`. */
export function creditProduct(
  config: StoreConfig,
  cents: number
): StoreProduct | undefined {
  return config.products.find(
    (p) => p.kind === 'credits' && p.creditsCents === cents
  );
}

/** The proof to send for a finished purchase; none until it is paid. */
export function proofFor(
  platform: StorePlatform,
  purchase: PluginPurchase
): StoreProof | undefined {
  if (
    purchase.purchaseState !== undefined &&
    purchase.purchaseState !== PURCHASED
  )
    return undefined;
  if (platform === 'ios') {
    return purchase.jwsRepresentation
      ? { platform: 'apple', signedTransaction: purchase.jwsRepresentation }
      : undefined;
  }
  return purchase.purchaseToken
    ? {
        platform: 'google',
        productId: purchase.productId,
        purchaseToken: purchase.purchaseToken,
      }
    : undefined;
}

/** Subscriptions are `subs` in the stores; wallet packs are one-time. */
export function productType(product: StoreProduct): 'subs' | 'inapp' {
  return product.kind === 'plan' ? 'subs' : 'inapp';
}
