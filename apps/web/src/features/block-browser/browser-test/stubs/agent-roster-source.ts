import { buildAgentRoster } from '../../../agents-view/core/roster';
import type { AgentRosterSource } from '../../../agents-view/queries/agent-roster-source';

export type { AgentRosterSource } from '../../../agents-view/queries/agent-roster-source';

// The built-in agents plus two coding agents on a paired machine, as the
// roster lists them once the machine is connected.
const MACHINE = 'runtime-this-mac';
const codingAgent = (id: string, name: string, model: string) => ({
  bot: { id, name, handle: id },
  harness: 'macrod',
  harness_id: MACHINE,
  is_coding: true,
  default_model: model,
});

export const FIXTURE_ROSTER = buildAgentRoster({
  agents: [
    codingAgent('bot-claude-code', 'Claude Code', 'claude-code'),
    codingAgent('bot-codex', 'Codex', 'codex'),
  ],
  runtimes: [{ id: MACHINE, name: 'This Mac', connected: true }],
  cursorConnected: false,
  cursorNeedsConnection: false,
  macroDefaultModel: 'chat-default',
});

export function createAgentRosterSource(): AgentRosterSource {
  return {
    roster: () => FIXTURE_ROSTER,
    loading: () => false,
    availabilityLoading: () => false,
    error: () => false,
    cursorConnected: () => false,
  };
}
