import {
  useRestoreStorePurchasesMutation,
  useStoreConfigQuery,
  useVerifyStorePurchaseMutation,
} from '@queries/auth';
import { queryReadyGate } from '@queries/gate';
import type { BillingInterval } from '@service-auth/generated/schemas/billingInterval';
import type { PaidPlanTier } from '../plans';
import {
  buyProduct,
  heldPurchases,
  StorePurchaseError,
  storePlatform,
} from './bridge';
import {
  type BuyingMode,
  buyingMode,
  creditProduct,
  planProduct,
  proofFor,
  type StoreConfig,
  type StoreProduct,
} from './policy';

/** How a store purchase ended, for the screen to say. */
export type StoreOutcome = 'bought' | 'cancelled' | 'pending';

/**
 * Buying through the App Store or Google Play. In a phone app this is the
 * only way to buy; elsewhere `mode()` is `web` and nothing here is used.
 */
export function useStoreBuying() {
  const platform = storePlatform();
  const config = useStoreConfigQuery({ enabled: () => platform !== undefined });
  const verify = useVerifyStorePurchaseMutation();
  const restore = useRestoreStorePurchasesMutation();

  const loaded = (): StoreConfig | undefined =>
    queryReadyGate(config) ? (config.data as StoreConfig) : undefined;
  const mode = (): BuyingMode => buyingMode(platform, loaded());

  const buy = async (
    product: StoreProduct | undefined
  ): Promise<StoreOutcome> => {
    const current = loaded();
    if (!platform || !current?.accountToken || !product)
      throw new StorePurchaseError('failed', 'Purchases are unavailable');
    try {
      const purchase = await buyProduct(product, current.accountToken);
      const proof = proofFor(platform, purchase);
      // A purchase waiting on approval (a parent, a bank) arrives later
      // through the store's notifications; nothing to verify yet.
      if (!proof) return 'pending';
      await verify.mutateAsync(proof);
      return 'bought';
    } catch (error) {
      if (error instanceof StorePurchaseError && error.kind === 'cancelled')
        return 'cancelled';
      throw error;
    }
  };

  return {
    mode,
    pending: () => verify.isPending || restore.isPending,
    restoring: () => restore.isPending,
    buyPlan: (tier: PaidPlanTier, interval: BillingInterval) => {
      const current = loaded();
      return buy(current && planProduct(current, tier, interval));
    },
    buyCredits: (cents: number) => {
      const current = loaded();
      return buy(current && creditProduct(current, cents));
    },
    /** Re-apply what the store already holds; resolves to how many applied. */
    restore: async (): Promise<number> => {
      if (!platform) return 0;
      const proofs = (await heldPurchases())
        .map((purchase) => proofFor(platform, purchase))
        .filter((proof) => proof !== undefined);
      if (proofs.length === 0) return 0;
      const result = await restore.mutateAsync(proofs);
      return result.applied;
    },
  };
}
