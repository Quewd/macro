import { describe, expect, it } from 'vitest';
import { localAgentKind, localAgentSetupChoices } from './local-agent-kinds';
import type { RosterAgent } from './roster';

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
});
