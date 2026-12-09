import type { TerminalSession, TerminalSource } from './bridge';

/** The agent fields the pick reads; structural so tests need no wire type. */
export type ContinueAgent = {
  bot: { id: string };
  harness: string;
  harness_id?: string | null;
  default_model?: string | null;
  is_coding?: boolean | null;
};

/** The runtime fields the pick reads. */
export type ContinueRuntime = { id: string; connected: boolean };

const CLAUDE_MODEL = /^(claude|sonnet|opus|haiku|fable)/i;
const CODEX_MODEL = /^(gpt|codex|o\d)/i;

function runsSource(agent: ContinueAgent, source: TerminalSource): boolean {
  const model = agent.default_model ?? '';
  return source === 'claudeCode'
    ? CLAUDE_MODEL.test(model)
    : CODEX_MODEL.test(model);
}

/**
 * The agent that can pick up a terminal session: one of the person's own
 * agents on a computer paired to Quewd and connected now, running the same
 * agent (Claude Code or Codex). A coding agent wins over a chat one.
 */
export function continueAgentFor(
  source: TerminalSource,
  agents: readonly ContinueAgent[],
  runtimes: readonly ContinueRuntime[]
): ContinueAgent | undefined {
  const connected = new Set(
    runtimes.filter((runtime) => runtime.connected).map((runtime) => runtime.id)
  );
  const fits = agents.filter(
    (agent) =>
      agent.harness === 'macrod' &&
      !!agent.harness_id &&
      connected.has(agent.harness_id) &&
      runsSource(agent, source)
  );
  return fits.find((agent) => agent.is_coding) ?? fits[0];
}

/** The create request that resumes `session` as a Quewd chat. */
export function continueRequest(
  session: Pick<TerminalSession, 'id' | 'cwd'>,
  botId: string,
  id: string
) {
  return { id, botId, workspace: session.cwd, resumeSessionId: session.id };
}
