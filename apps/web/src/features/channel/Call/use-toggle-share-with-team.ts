import { useUserId } from '@core/context/user';
import {
  useCallRecordQuery,
  useToggleShareWithTeamMutation,
} from '@queries/call/call';
import { useCurrentTeamQuery } from '@queries/team/teams';
import { useCallContext } from './CallContext';

/**
 * Whether `userId` may put a call into (or take it out of) team memory: its
 * creator and the creator's teammates may; anyone else in the channel (an
 * outside client) may not. Mirrors the server, which answers 403 otherwise.
 */
export function mayToggleTeamMemory(args: {
  userId: string | undefined;
  createdBy: string | undefined;
  teamMemberIds: readonly string[];
}): boolean {
  const { userId, createdBy, teamMemberIds } = args;
  if (!userId || !createdBy) return false;
  const me = userId.toLowerCase();
  const creator = createdBy.toLowerCase();
  if (me === creator) return true;
  const team = teamMemberIds.map((id) => id.toLowerCase());
  return team.includes(me) && team.includes(creator);
}

/**
 * Team sharing controls for the active call.
 *
 * `toggle` flips the live call's share-with-team toggle through
 * `POST /call/record/{id}/share-with-team/toggle` and mirrors the new value
 * into the local call store. Only the call's creator and the creator's
 * teammates may flip it (`mayToggle`); the toggle becomes canonical team
 * sharing (view for the creator's team) when the call is archived.
 * Standalone calls never enter team memory.
 */
export function useActiveCallTeamShare() {
  const callCtx = useCallContext();
  const mutation = useToggleShareWithTeamMutation();
  const userId = useUserId();
  const record = useCallRecordQuery(() => callCtx.activeCallId() ?? '');
  const team = useCurrentTeamQuery();

  const mayToggle = () =>
    mayToggleTeamMemory({
      userId: userId(),
      // Gate on success: reading a pending query's data suspends.
      createdBy: record.isSuccess ? record.data.createdBy : undefined,
      teamMemberIds: team.isSuccess
        ? (team.data?.members.map((m) => m.user_id) ?? [])
        : [],
    });

  const canToggle = () =>
    callCtx.activeCallId() !== null &&
    callCtx.activeChannelId() !== null &&
    mayToggle();

  const toggle = async () => {
    const callId = callCtx.activeCallId();
    if (!callId || !canToggle()) return;
    const newValue = await mutation.mutateAsync(callId);
    callCtx.setSharedWithTeam(newValue);
  };

  return { toggle, canToggle, mayToggle, isPending: () => mutation.isPending };
}
