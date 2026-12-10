import { SETTINGS_TAB_GROUPS } from '@core/constant/settingsTabsConfig';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./Team', () => ({
  CreateTeamDialog: () => null,
  InviteToTeamDialog: () => null,
}));

const { CREATE_TEAM_NAV_ITEM, withCreateTeamItem } = await import(
  './TeamSidebarAction'
);

describe('Create a team in the settings nav', () => {
  it('ends the Team group for people without a team', () => {
    const groups = withCreateTeamItem(SETTINGS_TAB_GROUPS, true);
    const team = groups.find((group) => group.id === 'team');
    expect(team?.items.at(-1)).toBe(CREATE_TEAM_NAV_ITEM);
    expect(team?.items.at(-1)?.label).toBe('Create a team');
    // Only the Team group changes.
    for (const group of groups.filter((group) => group.id !== 'team')) {
      expect(group.items).not.toContain(CREATE_TEAM_NAV_ITEM);
    }
  });

  it('is left out for people with a team, and while teams load', () => {
    expect(withCreateTeamItem(SETTINGS_TAB_GROUPS, false)).toBe(
      SETTINGS_TAB_GROUPS
    );
  });
});
