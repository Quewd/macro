import { getNativeMobilePlatform } from '@core/util/platform';
import {
  type PluginPurchase,
  productType,
  type StorePlatform,
  type StoreProduct,
} from './policy';

/** The phone app's store, or none on the web and desktop. */
export function storePlatform(): StorePlatform | undefined {
  const preview = previewedPlatform();
  if (preview) return preview;
  const platform = getNativeMobilePlatform();
  return platform === 'ios' || platform === 'android' ? platform : undefined;
}

/**
 * Dev only: a browser tab can act as a phone app for layout checks
 * (`localStorage['quewd:preview-store-platform'] = 'ios'`).
 */
function previewedPlatform(): StorePlatform | undefined {
  if (!import.meta.env.DEV || typeof localStorage === 'undefined') return;
  const value = localStorage.getItem('quewd:preview-store-platform');
  return value === 'ios' || value === 'android' ? value : undefined;
}

/** Why a purchase did not finish: the person backed out, or it failed. */
export class StorePurchaseError extends Error {
  constructor(
    readonly kind: 'cancelled' | 'failed',
    message: string
  ) {
    super(message);
  }
}

// Loaded on demand: the plugin only exists in the phone builds.
const loadPlugin = () => import('@choochmeque/tauri-plugin-iap-api');

/**
 * Open the store's purchase sheet for `product`, tagging the purchase with
 * the account token so the server can match it to this account.
 */
export async function buyProduct(
  product: StoreProduct,
  accountToken: string
): Promise<PluginPurchase> {
  const platform = storePlatform();
  if (!platform) throw new StorePurchaseError('failed', 'Not a phone app');
  const iap = await loadPlugin();
  try {
    return await iap.purchase(
      product.id,
      productType(product),
      platform === 'ios'
        ? { appAccountToken: accountToken }
        : { obfuscatedAccountId: accountToken }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new StorePurchaseError(
      /cancel/i.test(message) ? 'cancelled' : 'failed',
      message
    );
  }
}

/** Every purchase the store still holds for the signed-in store account. */
export async function heldPurchases(): Promise<PluginPurchase[]> {
  const iap = await loadPlugin();
  const [subs, once] = await Promise.all([
    iap.restorePurchases('subs'),
    iap.restorePurchases('inapp'),
  ]);
  return [...subs.purchases, ...once.purchases];
}
