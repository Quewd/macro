import { describe, expect, it } from 'vitest';
import { localAgentKind, localAgentSetupChoices } from './local-agent-kinds';
import { MACRO_PERSONA_ID, type RosterAgent } from './roster';

const saved = (name: string): RosterAgent => ({
  id: `bot-${name}`,
  botId: `bot-${name}`,
  kind: 'agent',
  name,
  handle: name,
  harness: 'macrod',
  share: 'private',
  runtime: { label: 'Laptop', connected: true },
});

describe('local agent kinds in the picker', () => {
  it('lists every local agent kind when none is saved', () => {
    expect(localAgentSetupChoices([]).map((agent) => agent.name)).toEqual([
      'Claude Code',
      'Codex (ChatGPT)',
      'Hermes',
      'OpenCode',
      'OpenClaw',
    ]);
  });

  it('leaves out kinds already saved, so each kind shows once', () => {
    const names = localAgentSetupChoices([saved('Claude Code')]).map(
      (agent) => agent.name
    );
    expect(names).not.toContain('Claude Code');
    expect(names).toContain('Codex (ChatGPT)');
  });

  it('offers setup instead of starting an unsaved kind', () => {
    const [choice] = localAgentSetupChoices([]);
    expect(choice?.unavailableReason).toBeTruthy();
    expect(choice?.connectLabel).toBeTruthy();
    expect(choice && localAgentKind(choice)).toBe('claude-code');
  });

  it('keeps Claude Code and Codex listed when a Quewd agent is named for a model', () => {
    const quewdAgent = (name: string, model: string): RosterAgent => ({
      ...saved(name),
      harness: 'macro-inmem',
      defaultModel: model,
      runtime: { label: 'Quewd', connected: true },
    });
    const names = localAgentSetupChoices([
      {
        ...quewdAgent('Quewd', 'claude-sonnet-5-5'),
        id: MACRO_PERSONA_ID,
        botId: undefined,
      },
      quewdAgent('Claude helper', 'claude-sonnet-5-5'),
      quewdAgent('ChatGPT writer', 'gpt-5'),
    ]).map((agent) => agent.name);
    expect(names).toContain('Claude Code');
    expect(names).toContain('Codex (ChatGPT)');
  });

  it('reads the kind from the harness and name, never from a Quewd agent', () => {
    expect(
      localAgentKind({
        id: 'bot-x',
        name: 'Claude helper',
        harness: 'macro-inmem',
      })
    ).toBeUndefined();
    expect(
      localAgentKind({
        id: MACRO_PERSONA_ID,
        name: 'Claude',
        harness: 'macrod',
      })
    ).toBeUndefined();
    expect(
      localAgentKind({ id: 'bot-y', name: 'Claude Code', harness: 'macrod' })
    ).toBe('claude-code');
  });
});
