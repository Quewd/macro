import { describe, expect, it } from 'vitest';
import { awaitsReply, withoutUnreadDot } from './conversation-reply';
import type { AgentConversationEntity } from './recent-conversations';

const NOW = Date.parse('2026-12-12T18:00:00Z');
const HOUR = 60 * 60 * 1000;

function session(
  overrides: Record<string, unknown> = {}
): AgentConversationEntity {
  return {
    type: 'agent_session',
    id: 's',
    name: 'Fix login',
    ownerId: 'me',
    botId: 'bot',
    status: 'ready',
    turnState: 'idle',
    createdAt: NOW - 30 * HOUR,
    updatedAt: NOW - HOUR,
    ...overrides,
  } as unknown as AgentConversationEntity;
}

describe('awaitsReply', () => {
  it('is true once the turn ends, read or not', () => {
    const seen = [{ state: 'seen' }];
    expect(awaitsReply(session(), NOW)).toBe(true);
    expect(awaitsReply(session({ notifications: () => seen }), NOW)).toBe(true);
    expect(awaitsReply(session({ turnState: 'disconnected' }), NOW)).toBe(true);
  });

  it('stops when the person replies and a turn is open again', () => {
    for (const turnState of ['starting', 'running', 'stopping'])
      expect(awaitsReply(session({ turnState }), NOW), turnState).toBe(false);
  });

  it('is false while blocked on a permission or an answer', () => {
    expect(awaitsReply(session({ turnState: 'blocked' }), NOW)).toBe(false);
  });

  it('is false for a chat idle over 24 hours', () => {
    expect(awaitsReply(session({ updatedAt: NOW - 24 * HOUR }), NOW)).toBe(
      true
    );
    expect(awaitsReply(session({ updatedAt: NOW - 24 * HOUR - 1 }), NOW)).toBe(
      false
    );
  });

  it('is false for failed, archived and never-used sessions', () => {
    expect(awaitsReply(session({ turnState: 'failed' }), NOW)).toBe(false);
    expect(
      awaitsReply(
        session({ archivedBy: 'user', archivedAt: '2026-12-12T17:00:00Z' }),
        NOW
      )
    ).toBe(false);
    expect(
      awaitsReply(session({ status: 'no_messages', turnState: 'idle' }), NOW)
    ).toBe(false);
  });
});

describe('withoutUnreadDot', () => {
  it('keeps the needs-you mark unless the title is already blue', () => {
    expect(withoutUnreadDot('waiting', false)).toBe('waiting');
    expect(withoutUnreadDot('waiting', true)).toBe('idle');
    expect(withoutUnreadDot('unread', false)).toBe('idle');
    expect(withoutUnreadDot('working', true)).toBe('working');
    expect(withoutUnreadDot('failed', false)).toBe('failed');
  });
});
