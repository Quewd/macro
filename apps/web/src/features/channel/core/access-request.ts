import type { ChannelAccessRequestState } from '@service-storage/generated/schemas/channelAccessRequestState';

/** What someone outside a channel can do about joining it. */
export type RequestToJoinView =
  | { kind: 'join' }
  | { kind: 'ask' }
  | { kind: 'pending' }
  | { kind: 'denied'; retryAfter: string }
  | { kind: 'wait'; retryAfter: string };

/**
 * Public channels are already open and direct messages never gain members, so
 * they offer nothing. An approval from before the person left the channel
 * lets them ask again. A teammate joins a team channel without asking.
 */
export function requestToJoinView(
  state: ChannelAccessRequestState
): RequestToJoinView | undefined {
  if (state.can_join) return { kind: 'join' };
  if (!state.can_request) return undefined;
  const status = state.request?.status;
  if (status === 'pending') return { kind: 'pending' };
  if (state.retry_after)
    return status === 'denied'
      ? { kind: 'denied', retryAfter: state.retry_after }
      : { kind: 'wait', retryAfter: state.retry_after };
  return { kind: 'ask' };
}

/** How the access page words itself; a teammate who may join is not refused. */
export function accessDeniedMessages(
  view: RequestToJoinView | undefined
): { title: string; signedIn: (email: string) => string } | undefined {
  if (view?.kind !== 'join') return undefined;
  return {
    title: 'Join this channel',
    signedIn: (email) => `You’re signed in as ${email}.`,
  };
}

/**
 * A teammate may read a team channel they have not joined, so its messages
 * load; until they join, show Join instead of the channel. Undecided (false)
 * until both the members and the join state have loaded.
 */
export function mustJoinFirst(input: {
  participantIds: readonly string[] | undefined;
  userId: string | undefined;
  canJoin: boolean | undefined;
}): boolean {
  if (!input.participantIds || !input.userId || input.canJoin !== true)
    return false;
  return !input.participantIds.includes(input.userId);
}
