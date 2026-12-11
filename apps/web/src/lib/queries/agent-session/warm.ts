import { MACRO_NEW_BOT_ID } from '@core/constant/quewdNew';
import { throwOnErr } from '@core/util/result';
import { agentHarnessServiceClient } from '@service-agent-harness/client';
import {
  type QueryClient,
  queryOptions,
  useQuery,
} from '@tanstack/solid-query';
import type { Accessor } from 'solid-js';
import { v7 as uuidv7 } from 'uuid';
import { queryClient } from '../client';
import { agentSessionWarmKeys } from './keys';

const CLIENT_WARM_TTL_MS = 5 * 60 * 1000;
type WarmSession = {
  id: string;
  model: string;
  instructions?: string | null;
  expires: number;
};

/** A reservation asked for and not yet answered, claimable by its id. */
let onTheWay:
  | { owner: string; id: string; answer: Promise<WarmSession | null> }
  | undefined;
/** Reservations claimed while on their way: their answer is not reused. */
const claimedOnTheWay = new Set<string>();
/** How long a prompt waits for a reservation on its way before going cold. */
const ON_THE_WAY_WAIT_MS = 3_000;

function warmAgentSessionQueryOptions(owner: string | undefined) {
  return queryOptions({
    queryKey: agentSessionWarmKeys.owner(owner).queryKey,
    enabled: !!owner,
    staleTime: CLIENT_WARM_TTL_MS,
    gcTime: CLIENT_WARM_TTL_MS,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (!owner) return null;
      // Keep one reservation in flight across Home -> Agents navigation.
      // Aborting on unmount would abandon its server ID and warm another.
      const id = uuidv7();
      const answer = (async (): Promise<WarmSession | null> => {
        const result = await throwOnErr(() =>
          agentHarnessServiceClient.warm(id)
        );
        if (!result.session) return null;
        return {
          id: result.session.id,
          model: result.session.model,
          instructions: result.session.instructions,
          expires: Date.now() + CLIENT_WARM_TTL_MS,
        };
      })();
      onTheWay = { owner, id, answer };
      try {
        const session = await answer;
        // Claimed while on its way: it is being used, not kept for later.
        return session && claimedOnTheWay.delete(session.id) ? null : session;
      } finally {
        if (onTheWay?.answer === answer) onTheWay = undefined;
      }
    },
  });
}

/** Best-effort speculation; never read its data into a Suspense boundary. */
export function useWarmAgentSessionQuery(userId: Accessor<string | undefined>) {
  return useQuery(() => warmAgentSessionQueryOptions(userId()));
}

/** Why a new session did or did not start on a warm reservation. */
export type WarmClaim =
  | 'hit'
  /** A reservation was ready on another model. */
  | 'miss_model'
  /** No reservation, or only an expired one. */
  | 'miss_none_ready'
  /** A reservation was ready with other instructions. */
  | 'miss_other'
  /** The session is not the owner's default agent, so none could match. */
  | 'not_attempted'
  /** A reservation is on its way; `ready` says whether it can be used. */
  | 'pending';

/**
 * Consume once, only for the owner and exact default-agent configuration.
 * Keep the empty cache fresh until creation finishes and releases server capacity.
 */
export function takeWarmAgentSession(
  options: {
    userId?: string;
    botId?: string;
    modelOverride?: string;
    instructions?: string;
    repoUrl?: string;
  },
  client: QueryClient = queryClient
): { id?: string; claim: WarmClaim; ready?: Promise<boolean> } {
  if (
    !options.userId ||
    (options.botId && options.botId !== MACRO_NEW_BOT_ID) ||
    options.repoUrl
  )
    return { claim: 'not_attempted' };
  const key = agentSessionWarmKeys.owner(options.userId).queryKey;
  const entry = client.getQueryData<WarmSession | null>(key);
  const coming = onTheWay;
  // Only the default configuration: a reservation's model is unknown until it
  // answers, and the block opens on its id either way.
  if (
    !entry &&
    coming?.owner === options.userId &&
    !options.modelOverride &&
    !options.instructions?.trim()
  ) {
    onTheWay = undefined;
    claimedOnTheWay.add(coming.id);
    const ready = Promise.race([
      coming.answer.then(
        (session) => !!session && session.id === coming.id,
        () => false
      ),
      new Promise<boolean>((resolve) =>
        setTimeout(() => resolve(false), ON_THE_WAY_WAIT_MS)
      ),
    ]);
    return { id: coming.id, claim: 'pending', ready };
  }
  if (!entry) return { claim: 'miss_none_ready' };
  if (entry.expires <= Date.now()) {
    client.setQueryData(key, null);
    return { claim: 'miss_none_ready' };
  }
  if (options.modelOverride && options.modelOverride !== entry.model)
    return { claim: 'miss_model' };
  if (
    (options.instructions?.trim() || '') !== (entry.instructions?.trim() || '')
  )
    return { claim: 'miss_other' };
  client.setQueryData(key, null);
  return { id: entry.id, claim: 'hit' };
}

function matchesWarmSession(
  session: WarmSession,
  options: { modelOverride?: string; instructions?: string }
): boolean {
  if (options.modelOverride && options.modelOverride !== session.model)
    return false;
  return (
    (options.instructions?.trim() || '') ===
    (session.instructions?.trim() || '')
  );
}

/** Prepare one replacement after creation succeeds, joining any existing request. */
export function replenishWarmAgentSession(
  userId: string,
  client: QueryClient = queryClient
): void {
  const key = agentSessionWarmKeys.owner(userId).queryKey;
  const query = client.getQueryState<WarmSession | null>(key);
  // A different configuration may have left a usable reservation in the cache.
  // No query means this owner has not mounted a warming surface.
  if (!query || query.data) return;
  client.invalidateQueries(
    { queryKey: key, exact: true },
    { cancelRefetch: false }
  );
}

const PRESTART_INTERVAL_MS = 60 * 1000;
const prestarted = new Map<string, number>();

/**
 * Best effort: ask the harness to start an existing session's runtime and MCP
 * connections as the session opens, so its next prompt does not wait for
 * them. At most once a minute per session; the harness ignores sessions that
 * are already up or not the caller's.
 */
export function prestartAgentSession(
  sessionId: string,
  now: number = Date.now()
): boolean {
  const last = prestarted.get(sessionId);
  if (last !== undefined && now - last < PRESTART_INTERVAL_MS) return false;
  prestarted.set(sessionId, now);
  void agentHarnessServiceClient.warm(sessionId);
  return true;
}
