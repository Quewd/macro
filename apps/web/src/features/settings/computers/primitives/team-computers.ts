import { isNativeStore } from '@core/mobile/isNativeStore';
import {
  useComputersQuery,
  useMacroComputersRollout,
} from '@queries/computers/computers';
import { queryReadyGate } from '@queries/gate';
import { useCurrentTeamQuery } from '@queries/team/teams';
import type { ComputerStatus } from '@service-auth/computers';

/**
 * The current team's live (not released) Quewd computers. Computers are
 * team-only and behind `enable-macro-computers`: with the flag off nothing is
 * fetched or shown, so Settings and Billing look as they do without them.
 */
export function useTeamComputers() {
  const flag = useMacroComputersRollout();
  const team = useCurrentTeamQuery();
  // The store apps sell nothing, so they never offer a computer.
  const enabled = () =>
    !isNativeStore() &&
    flag().enabled &&
    queryReadyGate(team) &&
    team.data !== null;
  const query = useComputersQuery(enabled);

  const computers = (): ComputerStatus[] =>
    query.isSuccess
      ? query.data.filter((computer) => computer.status !== 'released')
      : [];

  return {
    enabled,
    canPurchase: enabled,
    computers,
    failed: () => query.isError,
  };
}
