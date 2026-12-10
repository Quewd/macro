import type { ComputerHelper, TerminalSession, TerminalSource } from './bridge';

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

/**
 * The agent that can pick up a terminal session: one of the person's own
 * agents whose helper is paired on this Mac (the bridge reads the helpers'
 * profiles), connected now, and runs the same program as the session
 * (Claude Code or Codex). A coding agent wins over a chat one.
 */
export function continueAgentFor(
  source: TerminalSource,
  agents: readonly ContinueAgent[],
  runtimes: readonly ContinueRuntime[],
  helpers: readonly ComputerHelper[]
): ContinueAgent | undefined {
  const connected = new Set(
    runtimes.filter((runtime) => runtime.connected).map((runtime) => runtime.id)
  );
  const here = new Set(
    helpers
      .filter((helper) => helper.runs === source)
      .map((helper) => helper.harnessId)
  );
  const fits = agents.filter(
    (agent) =>
      agent.harness === 'macrod' &&
      !!agent.harness_id &&
      connected.has(agent.harness_id) &&
      here.has(agent.harness_id)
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
