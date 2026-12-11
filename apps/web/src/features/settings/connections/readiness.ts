import type { Harness } from '@service-storage/client';
import type { IntegrationStatus } from './integrations-list';

/** What the "run coding agents in Quewd" row shows. */
export type LocalAgentsState = {
  status: IntegrationStatus;
  statusLabel?: string;
  /** Names of the paired computers, for the description. */
  paired: string[];
};

/**
 * Connected when one of the user's own paired computers is online, by the
 * server's heartbeat; paired but none online reads Offline. Quewd's cloud
 * computers and teammates' machines are not the user's pairing and do not
 * count. (Pairing files on this Mac are not evidence: one can outlive its
 * computer or belong to another account.)
 */
export function localAgentsState(
  harnesses: readonly Harness[] | undefined
): LocalAgentsState {
  const own = (harnesses ?? []).filter(
    (harness) =>
      harness.access === 'owner' &&
      !harness.computer_id &&
      !harness.team_agent_user_id
  );
  const paired = [...new Set(own.map((harness) => pairedLabel(harness.name)))];
  const online = own.some((harness) => harness.connected);
  if (online) return { status: 'connected', paired };
  if (own.length > 0)
    return { status: 'disconnected', statusLabel: 'Offline', paired };
  return { status: 'available', paired };
}

/** The coding agent a pairing name ends in, by the name its agent goes by. */
const AGENT_NAMES: [RegExp, string][] = [
  [/claude/i, 'Claude Code'],
  [/chatgpt|codex|openai/i, 'Codex'],
  [/hermes/i, 'Hermes'],
  [/opencode/i, 'OpenCode'],
  [/openclaw/i, 'OpenClaw'],
];

/**
 * A paired computer as "<computer> (<agent>)", naming the agent it runs:
 * Codex signs in with a ChatGPT account, so "(ChatGPT)" reads "(Codex)".
 * A name with no agent in brackets is shown as it is.
 */
export function pairedLabel(name: string): string {
  const parts = /^(.*\S)\s*\(([^()]+)\)\s*$/.exec(name);
  if (!parts) return name;
  const [, computer, agent] = parts;
  const known = AGENT_NAMES.find(([pattern]) => pattern.test(agent));
  return `${computer} (${known ? known[1] : agent})`;
}
