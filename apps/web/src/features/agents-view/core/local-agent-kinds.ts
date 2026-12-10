import type { RosterAgent } from './roster';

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

/** The local agent kind an agent is, read from its setup id or its name. */
export function localAgentKind(agent: {
  id: string;
  name?: string;
}): LocalAgentSlug | undefined {
  if (agent.id.startsWith(SETUP_ID_PREFIX)) {
    const slug = agent.id.slice(SETUP_ID_PREFIX.length);
    return LOCAL_AGENT_KINDS.find((kind) => kind.slug === slug)?.slug;
  }
  const name = agent.name;
  if (!name) return undefined;
  return LOCAL_AGENT_KINDS.find((kind) => kind.match.test(name))?.slug;
}

/**
 * One "set up" choice for each local agent kind nobody has saved yet, so the
 * picker lists every agent; picking one opens the runtime settings.
 */
export function localAgentSetupChoices(
  roster: readonly RosterAgent[]
): RosterAgent[] {
  const saved = new Set(
    roster.map((agent) => localAgentKind(agent)).filter(Boolean)
  );
  return LOCAL_AGENT_KINDS.filter((kind) => !saved.has(kind.slug)).map(
    (kind) => ({
      id: `${SETUP_ID_PREFIX}${kind.slug}`,
      kind: 'agent',
      name: kind.name,
      handle: kind.slug,
      harness: 'macrod',
      share: 'private',
      runtime: { label: 'Your computer', connected: false },
      unavailableReason: 'Set up on your computer',
      connectLabel: 'Set up on your computer',
    })
  );
}
