import { throwOnErr } from '@core/util/result';
import { authServiceClient } from '@service-auth/client';
import { useMutation, useQuery } from '@tanstack/solid-query';
import { authKeys } from './keys';
import { invalidateBillingQueries } from './stripe-checkout';

type VerifyArgs = Parameters<typeof authServiceClient.verifyStorePurchase>[0];

/** What the server sells through the app stores, and whether it is on. */
export function useStoreConfigQuery(options?: { enabled: () => boolean }) {
  return useQuery(() => ({
    queryKey: authKeys.storeConfig.queryKey,
    queryFn: () => throwOnErr(() => authServiceClient.getStoreConfig()),
    enabled: options?.enabled() ?? true,
    staleTime: 60_000,
    throwOnError: false,
    retry: 1,
  }));
}

/** Send a finished store purchase to the server, then refresh billing. */
export function useVerifyStorePurchaseMutation() {
  return useMutation(() => ({
    mutationFn: async (proof: VerifyArgs) =>
      await throwOnErr(() => authServiceClient.verifyStorePurchase(proof)),
    onSuccess: () => invalidateBillingQueries(),
  }));
}

/** Re-apply the purchases the store already holds for this account. */
export function useRestoreStorePurchasesMutation() {
  return useMutation(() => ({
    mutationFn: async (purchases: VerifyArgs[]) =>
      await throwOnErr(() =>
        authServiceClient.restoreStorePurchases(purchases)
      ),
    onSuccess: () => invalidateBillingQueries(),
  }));
}
