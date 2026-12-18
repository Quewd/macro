import { storePlatform } from '@app/features/paywall/store-purchase/bridge';
import { useStoreBuying } from '@app/features/paywall/store-purchase/use-store-buying';
import { usePlansOnSale } from '@app/features/paywall/use-plans-on-sale';
import { useAnalytics } from '@app/lib/analytics/analytics-context';
import { t } from '@app/lib/i18n';
import { TraceFlow } from '@app/observability/flow';
import { useHasPaidAccess } from '@core/auth';
import { toast } from '@core/component/Toast/Toast';
import { LOCAL_ONLY } from '@core/constant/featureFlags';
import { PERMISSION_IDS } from '@core/constant/permissions';
import { usePermissions, useUserId } from '@core/context/user';
import { fireAndForget } from '@core/util/fireAndForget';
import { lazyNamed } from '@core/util/lazyNamed';
import { openExternalUrl } from '@core/util/url';
import {
  refreshBillingAfterCheckout,
  useAiBillingSummaryQuery,
  useCancelPayPalSubscriptionMutation,
  useChangePlanMutation,
  useCreateBillingPortalMutation,
  useCreateCheckoutSessionMutation,
  useSubscriptionStatusQuery,
  useSyncPayPalSeatsMutation,
  useSyncPayPalSubscriptionMutation,
  useTrialEligibilityQuery,
} from '@queries/auth';
import { useMacroComputersRollout } from '@queries/computers/computers';
import { queryReadyGate } from '@queries/gate';
import { useCurrentTeamQuery } from '@queries/team/teams';
import type { PaidPlan } from '@service-auth/ai-billing-types';
import type { BillingInterval } from '@service-auth/generated/schemas/billingInterval';
import { useSearchParams } from '@solidjs/router';
import {
  createMemo,
  type JSX,
  onCleanup,
  onMount,
  Show,
  Suspense,
} from 'solid-js';
import {
  billingReturnUrls,
  CHECKOUT_RETURN_SEARCH,
  paypalReturnNotice,
  syncPayPalReturn,
} from '../paywall/paypal-return';
import { BillingSettingsView } from './components/billing-settings-view';
import {
  getBillingState,
  getFreePlanCheckoutRequest,
  planChangeMessage,
} from './core/billing-state';

const TeamBillingBreakdown = lazyNamed(
  () => import('./components/team-billing-breakdown'),
  'TeamBillingBreakdown'
);

const BillingPreview =
  import.meta.env.DEV && LOCAL_ONLY
    ? lazyNamed(() => import('./views/billing-preview'), 'BillingPreview')
    : undefined;

export function Billing() {
  if (BillingPreview) {
    return (
      <Suspense fallback={<p role="status">Loading billing…</p>}>
        <BillingPreview
          renderLive={(controls) => <LiveBilling controls={controls} />}
        />
      </Suspense>
    );
  }
  return <LiveBilling />;
}

function LiveBilling(props: { controls?: JSX.Element }) {
  const permissions = usePermissions();
  const analytics = useAnalytics();
  const hasPaid = useHasPaidAccess();
  const userId = useUserId();
  const team = useCurrentTeamQuery();
  const summary = useAiBillingSummaryQuery();
  const macroComputers = useMacroComputersRollout();
  const changePlan = useChangePlanMutation();
  const checkout = useCreateCheckoutSessionMutation();
  const portal = useCreateBillingPortalMutation();
  const cancelPayPal = useCancelPayPalSubscriptionMutation();
  const syncPayPal = useSyncPayPalSubscriptionMutation();
  const [searchParams, setSearchParams] = useSearchParams();
  const syncSeats = useSyncPayPalSeatsMutation();
  const storeBuying = useStoreBuying();
  const effectiveHasPaid = () =>
    hasPaid() || (summary.isSuccess && summary.data.tier !== 'free');
  const trialEligibility = useTrialEligibilityQuery({
    enabled: () => !effectiveHasPaid(),
  });

  const subscriptionStatus = useSubscriptionStatusQuery({
    enabled: effectiveHasPaid,
  });

  const canManageSubscription = createMemo(() => {
    return permissions()?.includes(PERMISSION_IDS.WRITE_STRIPE_SUBSCRIPTION);
  });

  const userTeam = createMemo(() => {
    const currentTeam = queryReadyGate(team) ? team.data : undefined;
    const uid = userId();
    if (!currentTeam || !uid) return;

    return currentTeam.team;
  });

  const teamRole = createMemo(() => {
    const uid = userId();
    const team = userTeam();

    if (!team) return;

    return team.owner_id === uid ? 'owner' : 'member';
  });

  const onSale = usePlansOnSale();
  const billingAttributes = () => {
    const current = userTeam();
    return current ? { 'team.id': current.id } : undefined;
  };

  const state = () =>
    getBillingState({
      hasPaid: effectiveHasPaid(),
      canManageSubscription: canManageSubscription() === true,
      teamReady: team.isSuccess,
      teamRole: teamRole(),
      teamPlans: team.isSuccess
        ? team.data?.members.map(
            (member) =>
              (member as typeof member & { plan?: PaidPlan }).plan ?? 'premium'
          )
        : undefined,
      plansOnSale: onSale(),
      summary: summary.isSuccess
        ? {
            tier: summary.data.tier,
            canManageBilling: summary.data.can_manage_billing,
          }
        : undefined,
      aiUsageEnabled: true,
      pending: checkout.isPending || changePlan.isPending,
      existingSubscription: queryReadyGate(trialEligibility)
        ? trialEligibility.data.existingSubscription
        : false,
      trialEligible:
        trialEligibility.isSuccess && queryReadyGate(trialEligibility)
          ? trialEligibility.data.eligible
          : undefined,
      trialing: queryReadyGate(subscriptionStatus)
        ? !!subscriptionStatus.data.trialEnd
        : false,
      interval: queryReadyGate(subscriptionStatus)
        ? (subscriptionStatus.data.interval ?? undefined)
        : undefined,
    });

  const subscriptionProvider = () =>
    queryReadyGate(subscriptionStatus)
      ? subscriptionStatus.data.provider
      : undefined;
  // In a phone app a plan is bought only through the store; nothing here
  // opens a web checkout, portal or PayPal page for digital goods.
  const handleStoreBuy = async (plan: PaidPlan, interval: BillingInterval) => {
    const provider = subscriptionProvider();
    if (effectiveHasPaid() && provider !== 'apple' && provider !== 'google') {
      toast.failure('This plan is managed outside the app.');
      return;
    }
    try {
      const outcome = await storeBuying.buyPlan(plan, interval);
      if (outcome === 'bought') toast.success('Your plan is active.');
      if (outcome === 'pending')
        toast.success('Your purchase is waiting for approval.');
    } catch (error) {
      console.error(error);
      toast.failure("Couldn't complete the purchase. Try again.");
    }
  };

  const handleRestore = async () => {
    try {
      const applied = await storeBuying.restore();
      toast.success(
        applied > 0 ? 'Your purchases are restored.' : 'Nothing to restore.'
      );
    } catch (error) {
      console.error(error);
      toast.failure("Couldn't restore purchases. Try again.");
    }
  };

  const handleStoreManage = () => {
    const provider = subscriptionProvider();
    if (provider !== 'apple' && provider !== 'google') {
      toast.failure('This plan is managed outside the app.');
      return;
    }
    openExternalUrl(
      storePlatform() === 'ios'
        ? 'https://apps.apple.com/account/subscriptions'
        : 'https://play.google.com/store/account/subscriptions'
    );
  };

  const handleCheckout = async (plan: PaidPlan, interval: BillingInterval) => {
    if (state().existingSubscription) return;
    const eligible = state().trialEligible;
    if (plan === 'premium' && eligible === undefined) return;
    try {
      const request = getFreePlanCheckoutRequest(
        plan,
        eligible === true,
        interval
      );
      const url = await checkout.mutateAsync({
        ...request,
        ...billingReturnUrls(
          window.location.origin,
          plan,
          request.onboardingTrial
        ),
      });
      analytics.track('subscription_start', {
        type: plan,
        interval: request.interval,
      });
      window.location.href = url;
    } catch (error) {
      console.error(error);
      toast.failure(
        error instanceof Error
          ? error.message
          : "Couldn't start checkout. Try again."
      );
    }
  };

  // Back from a checkout started here: apply it at once and say how it went.
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const handleCheckoutReturn = async () => {
    const param = (key: string) => {
      const value = searchParams[key];
      return typeof value === 'string' ? value : undefined;
    };
    if (param('subscriptionSuccess') !== 'true') return;
    const id = param('subscription_id');
    const terms = { trial: param('trial') === 'true', plan: param('type') };
    // Confirm once: a reload does not repeat it.
    setSearchParams(
      Object.fromEntries(CHECKOUT_RETURN_SEARCH.map((key) => [key, undefined])),
      { replace: true }
    );
    const outcome = await syncPayPalReturn(
      syncPayPal.mutateAsync,
      id ? `?subscription_id=${encodeURIComponent(id)}` : ''
    );
    const notice = paypalReturnNotice(outcome, terms);
    if (notice.tone === 'success') toast.success(notice.text);
    else toast.alert(notice.text);
    // The plan card follows the license, summary and status.
    await refreshBillingAfterCheckout(() => disposed);
  };
  onMount(() => fireAndForget(handleCheckoutReturn(), 'billing-settings'));

  const handleChangePlan = async (plan: PaidPlan) => {
    try {
      const previousTier = state().tier;
      await changePlan.mutateAsync({ plan });
      analytics.track('plan_changed', { plan, from: previousTier });
      toast.success(planChangeMessage(previousTier, plan));
    } catch (error) {
      console.error(error);
      toast.failure("Couldn't change your plan. Try again.");
    }
  };

  const handleCancel = async () => {
    try {
      await cancelPayPal.mutateAsync();
      analytics.track('subscription_cancel', { tier: state().tier });
      await subscriptionStatus.refetch();
      toast.success('Your subscription is cancelled.');
    } catch (error) {
      console.error(error);
      toast.failure("Couldn't cancel your subscription. Try again.");
    }
  };

  // The team's size changed: PayPal bills the new count once the owner
  // approves it on PayPal's page, which returns here.
  const handleSyncSeats = async () => {
    try {
      const result = await syncSeats.mutateAsync({
        returnUrl: `${window.location.origin}/app/settings/billing`,
      });
      if (result.approveUrl) {
        window.location.href = result.approveUrl;
        return;
      }
      await subscriptionStatus.refetch();
    } catch (error) {
      console.error(error);
      toast.failure(t('settingsBilling.updateSeatsFailed'));
    }
  };

  const handleManage = async () => {
    try {
      const url = await portal.mutateAsync({
        returnUrl: `${window.location.origin}/app`,
      });
      window.location.href = url;
    } catch (error) {
      console.error(error);
      toast.failure("Couldn't open billing management. Try again.");
    }
  };

  return (
    <BillingSettingsView
      state={state()}
      controls={props.controls}
      renewalDate={
        queryReadyGate(subscriptionStatus)
          ? (subscriptionStatus.data.renewalDate ?? undefined)
          : undefined
      }
      trialEnd={
        queryReadyGate(subscriptionStatus)
          ? (subscriptionStatus.data.trialEnd ?? undefined)
          : undefined
      }
      paypal={
        storeBuying.mode() === 'web' &&
        queryReadyGate(subscriptionStatus) &&
        subscriptionStatus.data.provider === 'paypal'
          ? {
              cancelsAt: subscriptionStatus.data.cancelsAt ?? undefined,
              cancelling: cancelPayPal.isPending,
              onCancel: () => fireAndForget(handleCancel(), 'billing-settings'),
              billedSeats: subscriptionStatus.data.billedSeats ?? undefined,
              teamSeats: subscriptionStatus.data.teamSeats ?? undefined,
              syncingSeats: syncSeats.isPending,
              onSyncSeats: () =>
                fireAndForget(handleSyncSeats(), 'billing-settings'),
            }
          : undefined
      }
      scheduledChange={
        queryReadyGate(subscriptionStatus)
          ? (subscriptionStatus.data.scheduledChange ?? undefined)
          : undefined
      }
      computers={
        // Flag off: nothing to wait for, so no loading line flashes by.
        <Show when={macroComputers().enabled}>
          <Suspense
            fallback={<p role="status">{t('settingsBilling.loading')}</p>}
          >
            <Show
              when={
                queryReadyGate(subscriptionStatus)
                  ? subscriptionStatus.data.billing
                  : undefined
              }
            >
              {(billing) => (
                <TraceFlow
                  name="team.billing.breakdown"
                  attributes={billingAttributes()}
                >
                  <TeamBillingBreakdown billing={billing()} />
                </TraceFlow>
              )}
            </Show>
          </Suspense>
        </Show>
      }
      subscriptionStatusFailed={subscriptionStatus.isError}
      onRefreshStatus={() =>
        fireAndForget(subscriptionStatus.refetch(), 'billing-settings')
      }
      trialEligibilityFailed={!effectiveHasPaid() && trialEligibility.isError}
      onRefreshTrialEligibility={() =>
        fireAndForget(trialEligibility.refetch(), 'billing-settings')
      }
      onKeepPlan={(plan) =>
        fireAndForget(handleChangePlan(plan), 'billing-settings')
      }
      store={
        storeBuying.mode() === 'web'
          ? undefined
          : {
              available: storeBuying.mode() === 'store',
              restoring: storeBuying.restoring(),
              onRestore: () =>
                fireAndForget(handleRestore(), 'billing-settings'),
            }
      }
      onManage={() =>
        storeBuying.mode() === 'web'
          ? fireAndForget(handleManage(), 'billing-settings')
          : handleStoreManage()
      }
      onSelectPlan={(plan, interval) =>
        fireAndForget(
          storeBuying.mode() !== 'web'
            ? handleStoreBuy(plan, interval)
            : effectiveHasPaid()
              ? handleChangePlan(plan)
              : handleCheckout(plan, interval),
          'billing-settings'
        )
      }
    />
  );
}
