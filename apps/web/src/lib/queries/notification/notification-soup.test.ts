import type { UnifiedNotification } from '@notifications/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const refreshAgentSessionLists = vi.fn(() => Promise.resolve());
vi.mock('@queries/agent-session/list-sync', () => ({
  refreshAgentSessionLists,
}));
vi.mock('../soup/graphql/feed-inserts', () => ({
  insertIntoMissingSoupFeeds: vi.fn(() => Promise.resolve()),
}));
vi.mock('../soup/normalized-cache', () => ({
  bumpSoupEntityNotifiedAt: vi.fn(),
}));

const { updateSoupForNotification } = await import('./notification-soup');

const notice = (entity_type: string, entity_id: string) =>
  ({
    id: 'n1',
    entity_type,
    entity_id,
    state: 'unseen',
    created_at: '2026-12-09T18:25:43Z',
    notification_metadata: { tag: 'agent_session_settled', content: {} },
  }) as unknown as UnifiedNotification;

describe('updateSoupForNotification', () => {
  beforeEach(() => refreshAgentSessionLists.mockClear());

  it('re-reads an agent session row when its agent finishes or asks', () => {
    updateSoupForNotification(notice('agent_session', 's1'));
    expect(refreshAgentSessionLists).toHaveBeenCalledWith('s1');
  });

  it('leaves other rows alone', () => {
    updateSoupForNotification(notice('document', 'd1'));
    expect(refreshAgentSessionLists).not.toHaveBeenCalled();
  });
});
