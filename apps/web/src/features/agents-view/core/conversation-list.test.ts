import { describe, expect, it } from 'vitest';
import {
  type ConversationFacts,
  conversationAttention,
} from './conversation-filters';
import { conversationSections } from './conversation-list';
import type { AgentConversationEntity } from './recent-conversations';

type Row = {
  type: 'agent_session' | 'chat';
  id: string;
  updatedAt: string;
  createdAt: string;
};

const at = (minute: number) =>
  new Date(Date.UTC(2026, 11, 9, 12, minute)).toISOString();

function row(id: string, updatedMinute: number, createdMinute = 0): Row {
  return {
    type: 'agent_session',
    id,
    updatedAt: at(updatedMinute),
    createdAt: at(createdMinute),
  };
}

const quiet: ConversationFacts = {
  mode: 'code',
  state: 'dormant',
  unread: false,
  pullRequest: null,
};

describe('conversationSections', () => {
  const favorites = new Set(['agent_session:pin-old', 'agent_session:pin-new']);

  it('puts the pinned session the agent just posted in at the top of Pinned', () => {
    const before = conversationSections(
      [row('pin-old', 1), row('pin-new', 5), row('recent', 3)],
      () => quiet,
      favorites,
      'updated'
    );
    expect(before.favorites.map((item) => item.id)).toEqual([
      'pin-new',
      'pin-old',
    ]);
    // The agent posts in the older pinned session: its activity moves.
    const after = conversationSections(
      [row('pin-old', 9), row('pin-new', 5), row('recent', 3)],
      () => quiet,
      favorites,
      'updated'
    );
    expect(after.favorites.map((item) => item.id)).toEqual([
      'pin-old',
      'pin-new',
    ]);
  });

  it('keeps Pinned by activity even when Conversations sort by creation', () => {
    const sections = conversationSections(
      [
        row('pin-old', 9, 1),
        row('pin-new', 5, 8),
        row('a', 2, 7),
        row('b', 6, 3),
      ],
      () => quiet,
      favorites,
      'created'
    );
    expect(sections.favorites.map((item) => item.id)).toEqual([
      'pin-old',
      'pin-new',
    ]);
    expect(sections.conversations.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('sorts Recent by latest activity', () => {
    const sections = conversationSections(
      [row('a', 1), row('b', 7), row('c', 4)],
      () => quiet,
      new Set(),
      'updated'
    );
    expect(sections.conversations.map((item) => item.id)).toEqual([
      'b',
      'c',
      'a',
    ]);
  });

  it('lifts a stopped session past its delay, or a blocked one, into Waiting on you, newest first', () => {
    const sections = conversationSections(
      [row('pin-old', 2), row('stopped', 3), row('blocked', 8), row('x', 9)],
      (item) => {
        if (item.id === 'stopped') return { ...quiet, waitingOnYou: true };
        if (item.id === 'blocked') return { ...quiet, state: 'waiting' };
        return quiet;
      },
      favorites,
      'updated'
    );
    expect(sections.waiting.map((item) => item.id)).toEqual([
      'blocked',
      'stopped',
    ]);
    expect(sections.favorites.map((item) => item.id)).toEqual(['pin-old']);
    expect(sections.conversations.map((item) => item.id)).toEqual(['x']);
  });
});

describe('conversationAttention read state', () => {
  const session = {
    type: 'agent_session',
    id: 's',
    name: 'S',
    botId: 'bot',
    turnState: 'idle',
    createdAt: at(0),
    updatedAt: at(5),
    notifications: () => [
      {
        id: 'n1',
        state: 'unseen',
        created_at: at(5),
        notification_metadata: {
          tag: 'agent_session_settled',
          content: { sessionId: 's', excerpt: 'Pushed.' },
        },
      },
    ],
  } as AgentConversationEntity;

  it('a turn end the server still calls unseen is Stopped', () => {
    expect(conversationAttention(session).state).toBe('stopped');
  });

  it('opened here a moment ago: the local mark-read makes it Done at once', () => {
    expect(conversationAttention(session, () => true).state).toBe('done');
  });
});
