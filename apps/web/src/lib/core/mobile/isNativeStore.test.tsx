import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ on: true }));
vi.mock('@core/mobile/isNativeStore', () => ({
  isNativeStore: () => native.on,
}));

import { clipTitle } from '@app/features/explore/core/hero-catalog';
import { nextOnboardingStep } from '@app/features/onboarding/core/steps';
import { StoreLimitNotice } from '@app/features/paywall/components/store-limit-notice';
import { SETTINGS_TAB_GROUPS } from '@core/constant/settingsTabsConfig';

/** Anything a store reviewer could read as selling or pointing to a purchase. */
const SELLING =
  /\$\s?\d|upgrade|premium|trial|billing|buy|price|\/mo|checkout|paypal|subscribe/i;

afterEach(() => {
  cleanup();
  native.on = true;
});

describe('store build sells nothing', () => {
  it('shows a limit with no price, plan or purchase wording', () => {
    render(() => (
      <StoreLimitNotice
        open
        onClose={() => {}}
        resetsAt="2026-12-30T00:00:00Z"
      />
    ));
    const text = document.body.textContent ?? '';
    expect(text).toContain('reached the limit');
    expect(text).not.toMatch(SELLING);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('shows only the kind of video, never a client name, in Explore', () => {
    expect(clipTitle({ title: 'Shipforce · Savings walkthrough' })).toBe(
      'Savings walkthrough'
    );
    native.on = false;
    expect(clipTitle({ title: 'Shipforce · Savings walkthrough' })).toBe(
      'Shipforce · Savings walkthrough'
    );
  });

  it('skips the Google connect steps in onboarding', () => {
    expect(nextOnboardingStep('security', 'completed')).toBe('tools');
  });

  it('keeps the settings tab list defined', () => {
    expect(SETTINGS_TAB_GROUPS.length).toBeGreaterThan(0);
  });
});
