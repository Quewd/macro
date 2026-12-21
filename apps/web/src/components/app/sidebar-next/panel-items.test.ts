import { describe, expect, it } from 'vitest';
import type { NavItemGates } from './nav-items';
import { panelItems } from './panel-items';

const gates = (overrides: Partial<NavItemGates> = {}): NavItemGates => ({
  showCustomers: true,
  showNotifications: true,
  showForYou: false,
  showCalls: false,
  showReviews: false,
  showActivity: false,
  showPasswords: false,
  showExternal: true,
  prefs: { hidden: new Set(['calls', 'reviews', 'booking-links']), order: [] },
  ...overrides,
});

describe('panelItems', () => {
  it('lists Home first and puts Notifications right under Chat', () => {
    const ids = panelItems(gates()).map((item) => item.id);
    expect(ids[0]).toBe('home');
    expect(ids[ids.indexOf('channels') + 1]).toBe('notifications');
  });

  it('names Messages Chat and gives Quew the wordmark, as the side panel does', () => {
    const items = panelItems(gates());
    expect(items.find((item) => item.id === 'channels')?.label).toBe('Chat');
    expect(items.find((item) => item.id === 'tasks')?.wordmark).toBe('quewd');
  });

  it('drops the bell when notifications are off', () => {
    const ids = panelItems(gates({ showNotifications: false })).map(
      (item) => item.id
    );
    expect(ids).not.toContain('notifications');
  });
});
