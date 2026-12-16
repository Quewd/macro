/** @vitest-environment jsdom */

import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, describe, expect, it } from 'vitest';
import { getBillingState } from '../settings/core/billing-state';
import { seatPlanOptions } from '../settings/views/shared/team-member-menu';
import { PaywallView } from './components/paywall-view';
import { type PaidPlanTier, plansOnSale } from './plans';

afterEach(cleanup);

/** What the server answers while only Premium has a payment plan behind it. */
const PREMIUM_ONLY = plansOnSale([
  { tier: 'free', purchasable: false },
  { tier: 'premium', purchasable: true },
  { tier: 'business', purchasable: false },
  { tier: 'max', purchasable: false },
]);

function paywall(hasPaid: boolean, onSale: readonly PaidPlanTier[]) {
  render(() => (
    <PaywallView
      state={getBillingState({
        hasPaid,
        canManageSubscription: true,
        plansOnSale: onSale,
        aiUsageEnabled: true,
        pending: false,
        interval: 'month',
      })}
      availability="ready"
      onDismiss={() => {}}
      onManagePlan={() => {}}
      onRetry={() => {}}
    />
  ));
}

describe('plans the server cannot take payment for', () => {
  it('are not on sale, nor is anything but Premium before the catalog loads', () => {
    expect(PREMIUM_ONLY).toEqual(['premium']);
    expect(plansOnSale(undefined)).toEqual(['premium']);
  });

  it('are not offered on the paywall', () => {
    paywall(false, PREMIUM_ONLY);
    expect(screen.getAllByText('Premium').length).toBeGreaterThan(0);
    expect(screen.queryByText('Business')).toBeNull();
    expect(screen.queryByText('Max')).toBeNull();
  });

  it('leave a Premium payer with no plan to move to', () => {
    paywall(true, PREMIUM_ONLY);
    expect(screen.getByText(/no higher plan/)).toBeTruthy();
    expect(screen.getByText('Manage your plan')).toBeTruthy();
  });

  it('are offered as a seat only to the seat that has them', () => {
    const plans = (plan: PaidPlanTier) =>
      seatPlanOptions({ annual: false, onSale: PREMIUM_ONLY, plan }).map(
        (option) => option.value
      );
    expect(plans('premium')).toEqual(['premium']);
    expect(plans('max')).toEqual(['premium', 'max']);
  });
});
