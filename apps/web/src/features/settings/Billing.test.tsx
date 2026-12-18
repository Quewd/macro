import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@solidjs/testing-library';
import { err, ok } from 'neverthrow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Billing } from './Billing';
import { BillingSettingsView } from './components/billing-settings-view';
import { getBillingState } from './core/billing-state';

const ALL_PAID = ['premium', 'business', 'max'] as const;

const mocks = vi.hoisted(() => ({
  teamReady: true,
  eligibility: {
    isSuccess: true,
    isPending: false,
    isError: false,
    data: { eligible: false, existingSubscription: false },
    refetch: vi.fn(),
  },
  checkout: vi.fn(() => new Promise<string>(() => {})),
  sync: vi.fn(),
  toast: { failure: vi.fn(), success: vi.fn(), alert: vi.fn() },
  refresh: vi.fn(async () => {}),
  search: {} as Record<string, string | undefined>,
  setSearch: vi.fn(),
  platform: undefined as 'ios' | 'android' | undefined,
  buyProduct: vi.fn(),
  verify: vi.fn(async () => ({ result: 'plan_granted' })),
  storeConfig: {
    isSuccess: true,
    isPending: false,
    isError: false,
    data: {
      enabled: true,
      accountToken: 'account-token',
      products: [
        {
          id: 'quewd.premium',
          kind: 'plan',
          tier: 'premium',
          interval: 'month',
        },
      ],
    },
  },
}));
vi.mock('@app/features/paywall/store-purchase/bridge', () => ({
  storePlatform: () => mocks.platform,
  buyProduct: mocks.buyProduct,
  heldPurchases: async () => [],
  StorePurchaseError: class extends Error {
    constructor(
      readonly kind: string,
      message: string
    ) {
      super(message);
    }
  },
}));
vi.mock('@solidjs/router', () => ({
  useSearchParams: () => [mocks.search, mocks.setSearch],
}));
vi.mock('@app/lib/analytics/analytics-context', () => ({
  useAnalytics: () => ({ track: vi.fn() }),
}));
vi.mock('@app/lib/analytics/posthog', () => ({
  useFeatureFlag: () => () => ({ enabled: false }),
}));
vi.mock('@core/auth', () => ({ useHasPaidAccess: () => () => false }));
vi.mock('@core/constant/featureFlags', () => ({ LOCAL_ONLY: false }));
vi.mock('@queries/computers/computers', () => ({
  useMacroComputersRollout: () => () => ({ enabled: false, loading: false }),
}));
vi.mock('@core/context/user', () => ({
  usePermissions: () => () => ['write:stripe_subscription'],
  useUserId: () => () => 'macro|returning@example.com',
  useLicenseStatus: () => () => 'inactive',
}));
vi.mock('@queries/team/teams', () => ({
  useCurrentTeamQuery: () => ({
    isSuccess: mocks.teamReady,
    isPending: false,
    data: undefined,
  }),
}));
vi.mock('@queries/auth', () => ({
  useAiBillingPlansQuery: () => ({
    isSuccess: true,
    isPending: false,
    isError: false,
    data: {
      plans: ['premium', 'business', 'max'].map((tier) => ({
        tier,
        purchasable: true,
      })),
    },
  }),
  useAiBillingSummaryQuery: () => ({
    isSuccess: true,
    data: { tier: 'free', can_manage_billing: true },
  }),
  useSubscriptionStatusQuery: () => ({ isPending: true }),
  useTrialEligibilityQuery: () => mocks.eligibility,
  useChangePlanMutation: () => ({ isPending: false }),
  useCreateBillingPortalMutation: () => ({ mutateAsync: vi.fn() }),
  useSyncPayPalSeatsMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useSyncPayPalSubscriptionMutation: () => ({
    mutateAsync: async (args: unknown) => {
      const result = await mocks.sync(args);
      if (result.isErr()) {
        const { ThrownResultError } = await import('@core/util/result');
        throw new ThrownResultError(result.error);
      }
      return result.value;
    },
  }),
  refreshBillingAfterCheckout: mocks.refresh,
  useStoreConfigQuery: () => mocks.storeConfig,
  useVerifyStorePurchaseMutation: () => ({
    isPending: false,
    mutateAsync: mocks.verify,
  }),
  useRestoreStorePurchasesMutation: () => ({
    isPending: false,
    mutateAsync: vi.fn(async () => ({ applied: 0, refused: 0 })),
  }),
  useCancelPayPalSubscriptionMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useCreateCheckoutSessionMutation: () => ({
    isPending: false,
    mutateAsync: mocks.checkout,
  }),
}));
vi.mock('@core/component/Toast/Toast', () => ({ toast: mocks.toast }));

beforeEach(() => {
  mocks.checkout.mockClear();
  mocks.platform = undefined;
  mocks.buyProduct.mockReset();
  mocks.verify.mockClear();
  mocks.teamReady = true;
  Object.assign(mocks.eligibility, {
    isSuccess: true,
    isPending: false,
    isError: false,
    data: { eligible: false, existingSubscription: false },
  });
});
afterEach(cleanup);

it.each([true, false])(
  'Billing sends the terms it advertises (eligible=%s)',
  (eligible) => {
    mocks.eligibility.data.eligible = eligible;
    render(() => <Billing />);
    expect(screen.queryByText('Free for one month!') !== null).toBe(eligible);
    fireEvent.click(screen.getByRole('button', { name: 'Get Premium' }));
    expect(mocks.checkout).toHaveBeenCalledWith({
      plan: 'premium',
      interval: 'month',
      onboardingTrial: eligible,
      successUrl: `${window.location.origin}/app/settings/billing?subscriptionSuccess=true&type=premium${eligible ? '&trial=true' : ''}`,
      cancelUrl: `${window.location.origin}/app/settings/billing?subscriptionCancel=true`,
    });
  }
);

it.each(['loading', 'error'])(
  'does not sell Pro on unconfirmed terms while eligibility is %s',
  (status) => {
    Object.assign(mocks.eligibility, {
      isSuccess: false,
      isPending: status === 'loading',
      isError: status === 'error',
    });
    render(() => <Billing />);
    expect(screen.queryByText('Free for one month!')).toBeNull();
    const button = screen.getByRole('button', { name: 'Get Premium' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(mocks.checkout).not.toHaveBeenCalled();
    if (status === 'error') {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(mocks.eligibility.refetch).toHaveBeenCalled();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Get Max' }));
    // Business and Max confirm their billing cycle in the modal (annual default).
    expect(mocks.checkout).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Continue to checkout' })
    );
    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        plan: 'max',
        interval: 'year',
        onboardingTrial: false,
      })
    );
  }
);

it('buys Business monthly once Billed monthly is chosen in the billing-cycle dialog', () => {
  render(() => <Billing />);
  fireEvent.click(screen.getByRole('button', { name: 'Get Business' }));
  fireEvent.click(screen.getByRole('radio', { name: /Billed monthly/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Continue to checkout' }));
  expect(mocks.checkout).toHaveBeenCalledWith(
    expect.objectContaining({
      plan: 'business',
      interval: 'month',
      onboardingTrial: false,
    })
  );
});

it('offers no paid plan change until the subscription interval is known', () => {
  render(() => (
    <BillingSettingsView
      state={getBillingState({
        plansOnSale: ALL_PAID,
        hasPaid: true,
        canManageSubscription: true,
        aiUsageEnabled: true,
        pending: false,
        summary: { tier: 'premium', canManageBilling: true },
      })}
      onManage={() => {}}
      onSelectPlan={() => {}}
    />
  ));
  expect(screen.queryByRole('button', { name: /^Upgrade to/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Switch to/ })).toBeNull();
});

it('offers no Pro card to an annual subscription', () => {
  render(() => (
    <BillingSettingsView
      state={getBillingState({
        plansOnSale: ALL_PAID,
        hasPaid: true,
        canManageSubscription: true,
        aiUsageEnabled: true,
        pending: false,
        summary: { tier: 'business', canManageBilling: true },
        interval: 'year',
      })}
      onManage={() => {}}
      onSelectPlan={() => {}}
    />
  ));
  expect(screen.queryByRole('button', { name: /Pro$/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Upgrade to Max' })).toBeTruthy();
  expect(screen.getByText(/\$200 \/ month, billed annually/)).toBeTruthy();
});

it('shows subscription management rather than replacement plans for a recoverable subscription', () => {
  mocks.eligibility.data.existingSubscription = true;
  render(() => <Billing />);
  expect(screen.getByRole('button', { name: 'Manage' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Get Premium' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Get Max' })).toBeNull();
  expect(mocks.checkout).not.toHaveBeenCalled();
});

it('keeps Max upgrades available after paid access recovers while eligibility data is retained', () => {
  const select = vi.fn();
  render(() => (
    <BillingSettingsView
      state={getBillingState({
        plansOnSale: ALL_PAID,
        hasPaid: true,
        canManageSubscription: true,
        aiUsageEnabled: true,
        pending: false,
        existingSubscription: true,
        summary: { tier: 'premium', canManageBilling: true },
        interval: 'month',
      })}
      onManage={() => {}}
      onSelectPlan={select}
    />
  ));
  fireEvent.click(screen.getByRole('button', { name: 'Upgrade to Max' }));
  expect(select).toHaveBeenCalledWith('max', 'month');
  fireEvent.click(screen.getByRole('button', { name: 'Upgrade to Business' }));
  expect(select).toHaveBeenCalledWith('business', 'month');
});

it('keeps known subscription management available after a failed eligibility refresh', () => {
  Object.assign(mocks.eligibility, {
    isSuccess: false,
    isPending: false,
    isError: true,
    data: { eligible: false, existingSubscription: true },
  });
  render(() => <Billing />);
  expect(screen.getByRole('button', { name: 'Manage' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Get Premium' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Get Max' })).toBeNull();
});

it('keeps management available when team lookup fails without enabling plan changes', () => {
  mocks.teamReady = false;
  mocks.eligibility.data.existingSubscription = true;
  render(() => <Billing />);
  expect(screen.getByRole('button', { name: 'Manage' })).toBeTruthy();
  expect(screen.getByText(/Use Manage to review/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Get Premium' })).toBeNull();
});

it('does not direct a user without billing permission to a hidden Manage action', () => {
  render(() => (
    <BillingSettingsView
      state={getBillingState({
        plansOnSale: ALL_PAID,
        hasPaid: false,
        canManageSubscription: false,
        aiUsageEnabled: false,
        pending: false,
        existingSubscription: true,
      })}
      onManage={() => {}}
      onSelectPlan={() => {}}
    />
  ));
  expect(screen.queryByRole('button', { name: 'Manage' })).toBeNull();
  expect(screen.queryByText(/Use Manage to review/)).toBeNull();
});

it('hides a previously confirmed trial after its background refresh fails', () => {
  Object.assign(mocks.eligibility, {
    isSuccess: false,
    isPending: false,
    isError: true,
    data: { eligible: true, existingSubscription: false },
  });
  render(() => <Billing />);
  expect(screen.queryByText('Free for one month!')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Get Premium' }).hasAttribute('disabled')
  ).toBe(true);
});

it('names the plan Premium and shows the trial instead of a billing period', () => {
  render(() => (
    <BillingSettingsView
      state={getBillingState({
        plansOnSale: ALL_PAID,
        hasPaid: true,
        canManageSubscription: true,
        aiUsageEnabled: true,
        pending: false,
        summary: { tier: 'premium', canManageBilling: true },
        trialing: true,
        interval: 'month',
      })}
      renewalDate="2027-01-08T10:00:00Z"
      trialEnd="2027-01-08T10:00:00Z"
      onManage={() => {}}
      onSelectPlan={() => {}}
    />
  ));
  expect(screen.getByRole('heading', { name: 'Premium plan' })).toBeTruthy();
  expect(
    screen.getByText(
      'Free trial until Jan 8, 2027. Then $40 per person per month.'
    )
  ).toBeTruthy();
  expect(screen.queryByText(/billing period ends/)).toBeNull();
});

describe('back from checkout', () => {
  afterEach(() => {
    mocks.search = {};
    mocks.setSearch.mockClear();
    mocks.refresh.mockClear();
    mocks.sync.mockReset();
    mocks.toast.success.mockClear();
    mocks.toast.alert.mockClear();
  });

  it('applies the PayPal subscription, confirms Premium and refreshes the plan card while still Free', async () => {
    // useHasPaidAccess is false here: the card must still refresh.
    mocks.sync.mockResolvedValue(ok({ active: true }));
    mocks.search = {
      subscriptionSuccess: 'true',
      type: 'premium',
      trial: 'true',
      subscription_id: 'I-ABC1',
    };
    render(() => <Billing />);
    await waitFor(() =>
      expect(mocks.toast.success).toHaveBeenCalledWith(
        "You're on Premium. Your 30-day free trial has started."
      )
    );
    expect(mocks.sync).toHaveBeenCalledWith({ subscriptionId: 'I-ABC1' });
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    // Shown once, through the router: a reload does not confirm again.
    expect(mocks.setSearch).toHaveBeenCalledWith(
      {
        subscriptionSuccess: undefined,
        subscriptionCancel: undefined,
        type: undefined,
        trial: undefined,
        subscription_id: undefined,
      },
      { replace: true }
    );
  });

  it('confirms a Stripe return and refreshes the plan card', async () => {
    mocks.sync.mockResolvedValue(ok({ active: false }));
    mocks.search = { subscriptionSuccess: 'true', type: 'premium' };
    render(() => <Billing />);
    await waitFor(() =>
      expect(mocks.toast.success).toHaveBeenCalledWith(
        'Your plan has been activated'
      )
    );
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
  });

  it('tells the buyer a second checkout was refunded', async () => {
    mocks.sync.mockResolvedValue(
      err([{ code: 'FORBIDDEN', message: 'Forbidden' }])
    );
    mocks.search = {
      subscriptionSuccess: 'true',
      type: 'premium',
      subscription_id: 'I-DUP1',
    };
    render(() => <Billing />);
    await waitFor(() =>
      expect(mocks.toast.alert).toHaveBeenCalledWith(
        'You already have a plan. The second payment was cancelled and refunded.'
      )
    );
  });

  it('tells the buyer a second free trial was refused', async () => {
    mocks.sync.mockResolvedValue(
      err([{ code: 'FORBIDDEN', message: 'Forbidden' }])
    );
    mocks.search = {
      subscriptionSuccess: 'true',
      type: 'premium',
      trial: 'true',
      subscription_id: 'I-DUP2',
    };
    render(() => <Billing />);
    await waitFor(() =>
      expect(mocks.toast.alert).toHaveBeenCalledWith(
        "You've already used your free trial."
      )
    );
  });
});

it('asks the owner to approve the seat count PayPal bills when the team grew', () => {
  const syncSeats = vi.fn();
  render(() => (
    <BillingSettingsView
      state={getBillingState({
        plansOnSale: ALL_PAID,
        hasPaid: true,
        canManageSubscription: true,
        aiUsageEnabled: true,
        pending: false,
        summary: { tier: 'premium', canManageBilling: true },
        interval: 'month',
      })}
      paypal={{
        cancelling: false,
        onCancel: () => {},
        billedSeats: 2,
        teamSeats: 3,
        syncingSeats: false,
        onSyncSeats: syncSeats,
      }}
      onManage={() => {}}
      onSelectPlan={() => {}}
    />
  ));
  expect(screen.getByText('Billed for 2 seats. Your team has 3.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Update seats' }));
  expect(syncSeats).toHaveBeenCalledTimes(1);
});

it.each([
  [3, 3],
  [4, 3],
])('says nothing about seats when PayPal bills %i of %i', (billed, team) => {
  render(() => (
    <BillingSettingsView
      state={getBillingState({
        plansOnSale: ALL_PAID,
        hasPaid: true,
        canManageSubscription: true,
        aiUsageEnabled: true,
        pending: false,
        summary: { tier: 'premium', canManageBilling: true },
        interval: 'month',
      })}
      paypal={{
        cancelling: false,
        onCancel: () => {},
        billedSeats: billed,
        teamSeats: team,
        syncingSeats: false,
        onSyncSeats: () => {},
      }}
      onManage={() => {}}
      onSelectPlan={() => {}}
    />
  ));
  expect(screen.queryByText(/Billed for/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Update seats' })).toBeNull();
});

describe('in a phone app', () => {
  it('buys a plan through the store and never opens a web checkout', async () => {
    mocks.platform = 'ios';
    mocks.buyProduct.mockResolvedValue({
      productId: 'quewd.premium',
      purchaseState: 0,
      jwsRepresentation: 'signed-transaction',
    });
    render(() => <Billing />);
    fireEvent.click(screen.getByRole('button', { name: 'Get Premium' }));
    await waitFor(() =>
      expect(mocks.verify).toHaveBeenCalledWith({
        platform: 'apple',
        signedTransaction: 'signed-transaction',
      })
    );
    expect(mocks.buyProduct).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'quewd.premium' }),
      'account-token'
    );
    expect(mocks.checkout).not.toHaveBeenCalled();
  });

  it('offers no plan to buy while the store is unavailable', () => {
    mocks.platform = 'android';
    mocks.storeConfig.data.enabled = false;
    try {
      render(() => <Billing />);
      expect(screen.queryByRole('button', { name: 'Get Premium' })).toBeNull();
      expect(screen.getByText(/not available in the app/)).toBeTruthy();
      expect(mocks.checkout).not.toHaveBeenCalled();
    } finally {
      mocks.storeConfig.data.enabled = true;
    }
  });
});
