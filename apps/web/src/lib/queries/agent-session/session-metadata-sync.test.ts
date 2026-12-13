import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./list-sync', () => ({ refreshAgentSessionLists: async () => {} }));
vi.mock('../preview/active-queries', () => ({
  refreshActiveGraphqlPreviewQueries: async () => {},
}));

import { queryClient } from '@queries/client';
import { agentSessionMergesKeys } from './keys';
import {
  handleAgentSessionUpdated,
  invalidateAgentSessionMetadata,
} from './session-metadata-sync';

const key = (id: string) => agentSessionMergesKeys.detail(id).queryKey;
const isStale = (id: string) =>
  queryClient.getQueryState(key(id))?.isInvalidated;

afterEach(() => queryClient.clear());

it('rereads the suggestion of a changed chat, and of the chat it is suggested in', async () => {
  queryClient.setQueryData(key('open'), {
    mergedIn: [],
    suggestion: { id: 'ask', sessionId: 'past' },
  });
  queryClient.setQueryData(key('past'), { mergedIn: [] });
  queryClient.setQueryData(key('other'), { mergedIn: [] });

  await handleAgentSessionUpdated({ agentSessionId: 'past' });
  expect(isStale('open')).toBe(true);
  expect(isStale('past')).toBe(true);
  expect(isStale('other')).toBe(false);
});

it('rereads every suggestion after the connection was lost', async () => {
  queryClient.setQueryData(key('open'), { mergedIn: [] });
  await invalidateAgentSessionMetadata();
  expect(isStale('open')).toBe(true);
});
