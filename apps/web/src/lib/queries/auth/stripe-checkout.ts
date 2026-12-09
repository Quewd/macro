import { throwOnErr } from '@core/util/result';
import { authServiceClient } from '@service-auth/client';
import { stripeServiceClient } from '@service-stripe/client';
import { useMutation, useQuery } from '@tanstack/solid-query';
import { queryClient } from '../client';
import { authKeys } from './keys';

function trialEligibilityQueryOptions(enabled: boolean) {
  return {
    queryKey: authKeys.trialEligibility.queryKey,
    queryFn: () => throwOnErr(() => authServiceClient.getTrialEligibility()),
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    throwOnError: false,
    retry: 1,
  };
}

/** Confirm introductory eligibility before advertising or requesting a trial. */
export function useTrialEligibilityQuery(options?: { enabled: () => boolean }) {
  return useQuery(() =>
    trialEligibilityQueryOptions(options?.enabled() ?? true)
  );
}

/** The arguments the Stripe client's v2 checkout accepts. */
export type CreateCheckoutSessionArgs = NonNullable<
  Parameters<typeof stripeServiceClient.createCheckoutSessionV2>[0]
>;

/**
 * Start a Stripe Checkout for a subscription plan; resolves to the hosted
 * URL to redirect to. Every checkout (onboarding, Billing settings) goes
 * through here so the network call lives in the queries package.
 */
export function useCreateCheckoutSessionMutation() {
  return useMutation(() => ({
    mutationFn: async (args: CreateCheckoutSessionArgs) => {
      const url = await stripeServiceClient.createCheckoutSessionV2(args);
      if (!url) {
        throw new Error('No checkout URL returned');
      }
      return url;
    },
    onError: () => {
      // The rejected offer is no longer confirmed. Clear it before refetching,
      // and never retry an advertised trial as an immediate charge.
      queryClient.resetQueries({
        queryKey: authKeys.trialEligibility.queryKey,
      });
    },
  }));
}

/** Open Stripe's hosted payment-method management, returning to the calling settings page. */
export function useCreateBillingPortalMutation() {
  return useMutation(() => ({
    mutationFn: async (args: { returnUrl: string }) =>
      await throwOnErr(
        async () => await authServiceClient.createPortalSession(args)
      ),
  }));
}

/**
 * Apply the PayPal subscription a checkout return names (or the caller's
 * pending ones without an id), so the plan does not wait on the webhook.
 */
export function useSyncPayPalSubscriptionMutation() {
  return useMutation(() => ({
    mutationFn: async (args: { subscriptionId?: string }) =>
      await throwOnErr(
        async () => await authServiceClient.syncPayPalSubscription(args)
      ),
  }));
}

const LICENSE_REFRESH_ATTEMPTS = 10;
const LICENSE_REFRESH_INTERVAL_MS = 1_000;

/**
 * After a checkout returns: refetch the license until it is paid (a Stripe
 * webhook lands late; a PayPal sync has already applied it), then the billing
 * summary, subscription status and trial offer that Billing shows.
 */
export async function refreshBillingAfterCheckout(
  isCancelled: () => boolean = () => false
): Promise<void> {
  for (let attempt = 0; attempt < LICENSE_REFRESH_ATTEMPTS; attempt++) {
    if (isCancelled()) return;
    await queryClient.refetchQueries({
      queryKey: authKeys.userInfo.queryKey,
      exact: true,
    });
    const license = queryClient.getQueryData<{ licenseStatus?: string }>(
      authKeys.userInfo.queryKey
    )?.licenseStatus;
    if (license === 'active' || license === 'trialing') break;
    if (attempt < LICENSE_REFRESH_ATTEMPTS - 1) {
      await new Promise((resolve) =>
        setTimeout(resolve, LICENSE_REFRESH_INTERVAL_MS)
      );
    }
  }
  if (isCancelled()) return;
  await invalidateBillingQueries();
}

/** Refetch what Billing shows about the plan: summary, status, trial offer. */
export async function invalidateBillingQueries(): Promise<void> {
  await Promise.all(
    [
      authKeys.aiBillingSummary.queryKey,
      authKeys.subscriptionStatus.queryKey,
      authKeys.trialEligibility.queryKey,
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey }))
  );
}

/** Bill the team's seat count through PayPal; may return an approval page. */
export function useSyncPayPalSeatsMutation() {
  return useMutation(() => ({
    mutationFn: async (args: { returnUrl: string }) =>
      await throwOnErr(
        async () => await authServiceClient.syncPayPalSeats(args)
      ),
  }));
}

/** Cancel a PayPal subscription; the plan lasts to the end of its period. */
export function useCancelPayPalSubscriptionMutation() {
  return useMutation(() => ({
    mutationFn: async () =>
      await throwOnErr(
        async () => await authServiceClient.cancelPayPalSubscription()
      ),
  }));
}
