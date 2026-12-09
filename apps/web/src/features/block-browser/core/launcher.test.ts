import { describe, expect, it } from 'vitest';
import { agentChatChoices, agentChatContent, launcherTiles } from './launcher';

describe('launcherTiles', () => {
  it('leads with document, sheet and canvas, then keeps every other creatable in order; Agent chat replaces Agent', () => {
    const menu = [
      'email',
      'routine',
      'agent',
      'database',
      'form',
      'md',
      'task',
      'canvas',
      'spreadsheet',
      'code',
    ].map((blockName) => ({ blockName }));

    expect(launcherTiles(menu).map((tile) => tile.blockName)).toEqual([
      'md',
      'spreadsheet',
      'canvas',
      'database',
      'email',
      'routine',
      'form',
      'task',
      'code',
    ]);
  });

  it('shows only what the create menu offers', () => {
    expect(launcherTiles([{ blockName: 'task' }])).toEqual([
      { blockName: 'task' },
    ]);
  });
});

describe('agent chat from the launcher', () => {
  it('opens a new conversation with the picked agent, in its own mode', () => {
    const codex = agentChatContent({ id: 'bot-codex', kind: 'coder' });
    expect(codex).toMatchObject({
      type: 'component',
      id: 'agents',
      params: {
        agentPage: 'new',
        composerAgentId: 'bot-codex',
        composerMode: 'code',
      },
    });
    const chat = agentChatContent({ id: 'macro', kind: 'agent' });
    expect(chat.params).toMatchObject({ composerMode: 'chat' });
  });

  it('asks again each time, so two picks start two conversations', () => {
    const first = agentChatContent({ id: 'bot-codex', kind: 'coder' });
    const second = agentChatContent({ id: 'bot-codex', kind: 'coder' });
    const request = (content: typeof first) =>
      content.type === 'component'
        ? (content.params as Record<string, unknown>)?.agentPageRequest
        : undefined;
    expect(request(first)).toEqual(expect.any(String));
    expect(request(first)).not.toBe(request(second));
  });
});

describe('agent chat choices', () => {
  it('offers every chat and coding agent that can start, in roster order', () => {
    const roster = [
      { id: 'macro', kind: 'agent' as const },
      {
        id: 'cursor',
        kind: 'coder' as const,
        unavailableReason: 'Connect Cursor',
      },
      { id: 'bot-claude-code', kind: 'coder' as const },
      { id: 'bot-codex', kind: 'coder' as const },
    ];
    expect(agentChatChoices(roster).map((agent) => agent.id)).toEqual([
      'macro',
      'bot-claude-code',
      'bot-codex',
    ]);
  });
});
