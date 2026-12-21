import type { RemoteFlag } from '@core/constant/featureFlags';
import { describe, expect, it } from 'vitest';
import { landingNavItemGates, resolveDefaultPage } from './default-page';

/** A rail with most items shown, to exercise ordering and gates. */
const RAIL_HIDDEN_IDS = ['calls', 'reviews', 'booking-links', 'activity'];

const prefs = (order: string[]) => ({
  hidden: new Set<string>(RAIL_HIDDEN_IDS),
  order,
});

describe('resolveDefaultPage', () => {
  it('opens a flagged top item while its flag has no answer yet', () => {
    const page = resolveDefaultPage(
      prefs(['external', 'mail', 'home']),
      () => undefined
    );
    expect(page.href).toBe('/external');
  });

  it('passes over a top item whose flag is off', () => {
    const answer = (flag: RemoteFlag) =>
      flag.key === 'enable-whatsapp-linked' ? false : undefined;
    const page = resolveDefaultPage(
      prefs(['external', 'mail', 'home']),
      answer
    );
    expect(page.id).toBe('mail');
  });

  it('never offers Pull requests, a developer tool, even with its flag on', () => {
    expect(landingNavItemGates(() => true).showReviews).toBe(false);
    const page = resolveDefaultPage(
      { hidden: new Set<string>(), order: ['reviews', 'mail'] },
      () => true
    );
    expect(page.id).not.toBe('reviews');
  });
});
