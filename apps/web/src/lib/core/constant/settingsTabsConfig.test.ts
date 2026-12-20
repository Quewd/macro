import { describe, expect, it } from 'vitest';
import { SETTINGS_TAB_GROUPS } from './settingsTabsConfig';

describe('settings nav groups', () => {
  it('reads Personal, People, Apps, Admin, then Advanced last', () => {
    expect(SETTINGS_TAB_GROUPS.map((group) => group.label)).toEqual([
      'Personal',
      'People',
      'Apps',
      'Admin',
      'Advanced',
    ]);
  });

  it('folds Tags and Integrations into Apps, and the developer pages into Advanced', () => {
    const tabs = (id: string) =>
      SETTINGS_TAB_GROUPS.find((group) => group.id === id)?.items.map(
        (item) => item.tab
      );
    expect(tabs('apps')).toEqual([
      'Email',
      'Calendar',
      'Calls',
      'Agents',
      'Routines',
      'CRM',
      'Tags',
      'Studio',
      'Connected',
    ]);
    expect(tabs('advanced')).toEqual([
      'Harness',
      'Agent',
      'API Keys',
      'Account Managers',
      'Bots',
    ]);
  });

  it('has no Macro-era Blocks, Workspace or Developer group', () => {
    const labels = SETTINGS_TAB_GROUPS.map((group) => group.label);
    for (const old of ['Blocks', 'Workspace', 'Developer']) {
      expect(labels).not.toContain(old);
    }
  });
});

// The page is titled Integrations; a link written from its name opened
// Account instead.
it('opens Integrations from its own name', async () => {
  const { settingsSlugToTab } = await import('./settingsTabsConfig');
  expect(settingsSlugToTab('integrations')).toBe('Connected');
});
