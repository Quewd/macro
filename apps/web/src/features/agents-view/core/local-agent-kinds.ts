import { MACRO_AGENT_BOT_ID } from '@core/constant/quewdAgent';
import { MACRO_CODER_BOT_ID } from '@core/constant/quewdCoder';
import type { ComposerRuntime } from '../../composer-tools/core/tools';
import { isQuewdHarness } from './agent-kind';
import { QUEWD_PERSONA_ID, type RosterAgent } from './roster';

/** The agents Quewd Desktop runs on a paired computer, as people name them. */
export const LOCAL_AGENT_KINDS = [
  { slug: 'claude-code', name: 'Claude Code', match: /claude/i },
  { slug: 'codex', name: 'Codex (ChatGPT)', match: /codex|chatgpt|openai/i },
  { slug: 'hermes', name: 'Hermes', match: /hermes/i },
  { slug: 'opencode', name: 'OpenCode', match: /opencode/i },
  { slug: 'openclaw', name: 'OpenClaw', match: /openclaw/i },
] as const;

export type LocalAgentSlug = (typeof LOCAL_AGENT_KINDS)[number]['slug'];

const SETUP_ID_PREFIX = 'local-setup:';

/** The harness local agents run on; every other harness is a Quewd agent. */
const LOCAL_HARNESS = 'macrod';

/** Quewd's own persona and bots are never a local agent kind. */
const QUEWD_IDS: ReadonlySet<string> = new Set([
  QUEWD_PERSONA_ID,
  MACRO_AGENT_BOT_ID,
  MACRO_CODER_BOT_ID,
]);

/**
 * The local agent kind an agent is, read from its setup id, or from its
 * harness and name. Never from its model: a Quewd agent running Claude or
 * GPT is not Claude Code or Codex.
 */
export function localAgentKind(agent: {
  id: string;
  botId?: string;
  name?: string;
  harness?: string;
}): LocalAgentSlug | undefined {
  if (agent.id.startsWith(SETUP_ID_PREFIX)) {
    const slug = agent.id.slice(SETUP_ID_PREFIX.length);
    return LOCAL_AGENT_KINDS.find((kind) => kind.slug === slug)?.slug;
  }
  if (QUEWD_IDS.has(agent.botId ?? agent.id) || QUEWD_IDS.has(agent.id))
    return undefined;
  if (agent.harness !== undefined && agent.harness !== LOCAL_HARNESS)
    return undefined;
  const name = agent.name;
  if (!name) return undefined;
  return LOCAL_AGENT_KINDS.find((kind) => kind.match.test(name))?.slug;
}

/**
 * Which runtime answers an agent's message box, for the tools its menus may
 * offer. Unknown (still loading) promises nothing.
 */
export function composerRuntimeOf(
  agent:
    | { id: string; botId?: string; name?: string; harness?: string }
    | undefined
): ComposerRuntime {
  if (!agent) return 'other';
  if (isQuewdHarness(agent.harness)) return 'quewd';
  return localAgentKind(agent) === 'claude-code' ? 'claude-code' : 'other';
}

/**
 * One "set up" choice for each local agent kind nobody has saved yet, so the
 * picker lists every agent; picking one opens the runtime settings.
 */
export function localAgentSetupChoices(
  roster: readonly RosterAgent[]
): RosterAgent[] {
  // Only agents that run on a paired computer count as a saved kind.
  const saved = new Set(
    roster
      .filter((agent) => agent.harness === LOCAL_HARNESS)
      .map((agent) => localAgentKind(agent))
      .filter(Boolean)
  );
  return LOCAL_AGENT_KINDS.filter((kind) => !saved.has(kind.slug)).map(
    (kind) => ({
      id: `${SETUP_ID_PREFIX}${kind.slug}`,
      kind: 'agent',
      name: kind.name,
      handle: kind.slug,
      harness: LOCAL_HARNESS,
      share: 'private',
      runtime: { label: 'Your computer', connected: false },
      unavailableReason: 'Set up on your computer',
      connectLabel: 'Set up on your computer',
    })
  );
}
