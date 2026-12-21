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
 * Trims the settings nav's People group: without a team only General stays, where the create-team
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
        // The group keeps its own label: no team name, so a placeholder
        // name ("Example") never reaches the nav.
        return teams[0]
          ? group
          : {
              ...group,
              items: group.items.filter((item) => item.tab === 'Team'),
            };
      });
  });
}
