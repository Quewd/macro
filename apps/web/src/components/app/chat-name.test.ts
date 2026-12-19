import { MOBILE_DOCK_VIEWS } from '@components/app/mobile/mobile-dock-views';
import { SIDEBAR_NEXT_NAV_ITEMS } from '@components/app/sidebar-next/nav-items';
import { t } from '@app/lib/i18n';
import { describe, expect, it } from 'vitest';

// Site audit 12-18: the desktop rail said Chat where the phone dock, the
// phone top bar and the pane title said Messages. One name everywhere.
describe('the channels destination', () => {
  it('is Chat on the phone, the sidebar and its own pane', () => {
    const dock = MOBILE_DOCK_VIEWS.find((view) => view.id === 'channels');
    const rail = SIDEBAR_NEXT_NAV_ITEMS.find((item) => item.id === 'channels');
    expect([dock?.label, rail?.label, t('channelSections.chat')]).toEqual([
      'Chat',
      'Chat',
      'Chat',
    ]);
  });
});
