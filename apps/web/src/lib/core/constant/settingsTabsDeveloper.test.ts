import { createRoot } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Must not break: a normal account's settings list no developer page, on
// phone or desktop; the admin panel permission brings them back.
const permission = vi.hoisted(() => ({ admin: false }));
vi.mock('../context/user', () => ({
  useHasPermission: () => () => permission.admin,
  useUserInfo: () => () => ({}),
}));
const touch = vi.hoisted(() => ({ on: false }));
vi.mock('../mobile/isTouchDevice', () => ({ isTouchDevice: () => touch.on }));
vi.mock('../mobile/isMobile', () => ({ isMobile: () => touch.on }));

const { DEVELOPER_SETTINGS_TABS, SETTINGS_TAB_GROUPS, useSettingsTabs } =
  await import('./settingsTabsConfig');

function listed() {
  return createRoot((dispose) => {
    const { groups, searchGroups } = useSettingsTabs();
    const nav = groups().flatMap((group) => group.items.map((i) => i.tab));
    const search = searchGroups().flatMap((group) =>
      group.items.map((i) => i.tab)
    );
    dispose();
    return { nav, search };
  });
}

const DEVELOPER_TEXT = [
  'Harness',
  'Agent',
  'API Keys',
  'Account Managers',
  'Bots',
] as const;

describe('developer settings', () => {
  beforeEach(() => {
    permission.admin = false;
    touch.on = false;
  });

  it('are every page in the Advanced group', () => {
    const advanced = SETTINGS_TAB_GROUPS.find((g) => g.id === 'advanced');
    expect(advanced?.items.map((item) => item.tab)).toEqual([
      ...DEVELOPER_SETTINGS_TABS,
    ]);
    expect([...DEVELOPER_SETTINGS_TABS]).toEqual([...DEVELOPER_TEXT]);
  });

  for (const phone of [false, true]) {
    it(`are not listed or searchable for a normal account (${phone ? 'phone' : 'desktop'})`, () => {
      touch.on = phone;
      const { nav, search } = listed();
      for (const tab of DEVELOPER_TEXT) {
        expect(nav).not.toContain(tab);
        expect(search).not.toContain(tab);
      }
      expect(nav).toContain('Account');
      expect(nav).toContain('Agents');
    });
  }

  it('come back with the admin panel permission', () => {
    permission.admin = true;
    const { nav } = listed();
    for (const tab of DEVELOPER_TEXT) expect(nav).toContain(tab);
  });

  it('phone and desktop list the same pages', () => {
    touch.on = false;
    const desktop = listed().nav;
    touch.on = true;
    const phone = listed().nav;
    expect(phone).toEqual(desktop);
    expect(desktop).toContain('Shortcuts');
    expect(desktop).toContain('Routines');
  });
});
