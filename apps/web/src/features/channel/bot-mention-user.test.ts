import type { Bot } from '@service-storage/generated/schemas/bot';
import { describe, expect, it } from 'vitest';
import { botMentionUser } from './bot-mention-user';

const bot = (overrides: Partial<Bot> = {}): Bot =>
  ({
    id: 'b1',
    kind: 'owned',
    name: 'Pong Test',
    handle: 'pongtest',
    has_agent: true,
    created_at: '2026-12-19T00:00:00Z',
    updated_at: '2026-12-19T00:00:00Z',
    ...overrides,
  }) as Bot;

describe('botMentionUser', () => {
  it('finds an agent by the handle Settings shows, not only by its display name', () => {
    const user = botMentionUser(bot(), false);
    expect(user.id).toBe('bot|b1');
    expect(user.name).toBe('Pong Test');
    expect(user.email).toBe('Pong Test');
    expect(user.searchAliases).toEqual(['pongtest']);
  });

  it('keeps the offline mark and has no alias for a bot without a handle', () => {
    const user = botMentionUser(bot({ handle: '' }), true);
    expect(user.offline).toBe(true);
    expect(user.searchAliases).toBeUndefined();
  });
});
