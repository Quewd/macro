import {
  isTeamSettingsGroup,
  type SettingsTabGroup,
} from '@core/constant/settingsTabsConfig';
import {
  useGmailAvailable,
  useOutlookAvailable,
} from '@queries/auth/outlook-link';
import { useUserTeamsQuery } from '@queries/team/teams';
import { type Accessor, createMemo } from 'solid-js';

/**
 * Names the settings nav's team group after the viewer's team
 * (`Team · Quewd`). Without a team only General stays, where the create-team
 * prompt and pending invitations live. Email stays out of the nav until a
 * mail provider can be connected here, since the page would only say
 * "Not available yet".
 */
export function useTeamSettingsGroups(groups: Accessor<SettingsTabGroup[]>) {
  const userTeamsQuery = useUserTeamsQuery();
  const gmail = useGmailAvailable();
  const outlook = useOutlookAvailable();
  return createMemo(() => {
    // Keep every page while teams load so the nav doesn't jump.
    const teams = userTeamsQuery.isSuccess ? userTeamsQuery.data : undefined;
    const emailConnectable = gmail() || outlook();
    return groups()
      .map((group) =>
        emailConnectable
          ? group
          : {
              ...group,
              items: group.items.filter((item) => item.tab !== 'Email'),
            }
      )
      .filter((group) => group.items.length > 0)
      .map((group) => {
        if (!isTeamSettingsGroup(group) || !teams) return group;
        const team = teams[0];
        return team
          ? { ...group, label: `${group.label} · ${team.name}` }
          : {
              ...group,
              items: group.items.filter((item) => item.tab === 'Team'),
            };
      });
  });
}
