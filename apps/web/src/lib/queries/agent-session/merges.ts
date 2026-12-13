import { throwOnErr } from '@core/util/result';
import { agentHarnessServiceClient } from '@service-agent-harness/client';
import { queryOptions, useQuery } from '@tanstack/solid-query';
import type { Accessor } from 'solid-js';
import { agentSessionMergesKeys } from './keys';

function sessionMergesQueryOptions(sessionId: string | undefined) {
  return queryOptions({
    queryKey: agentSessionMergesKeys.detail(sessionId ?? '').queryKey,
    queryFn: async () =>
      throwOnErr(() => agentHarnessServiceClient.getSessionMerges(sessionId!)),
    enabled: Boolean(sessionId),
    // The server merges past chats on its own while the record is cached.
    staleTime: 0,
  });
}

/** The past chats merged into a session, and the one it went into. Owner only. */
export function useSessionMergesQuery(sessionId: Accessor<string | undefined>) {
  return useQuery(() => sessionMergesQueryOptions(sessionId()));
}
