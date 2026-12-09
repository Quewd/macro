import { useAgentsQuery } from '@queries/agents/agents';
import { queryReadyGate } from '@queries/gate';
import { useRunnableHarnessDirectoryQuery } from '@queries/harnesses/harnesses';
import { agentHarnessServiceClient } from '@service-agent-harness/client';
import type { CreateAgentSessionRequest } from '@service-agent-harness/generated/schemas';
import { createSignal } from 'solid-js';
import { v7 as uuidv7 } from 'uuid';
import type { TerminalSession } from '../core/bridge';
import { continueAgentFor, continueRequest } from '../core/continue';

/**
 * `resumeSessionId` is new on the create route and not yet in the
 * generated schema.
 */
type ResumeRequest = CreateAgentSessionRequest & { resumeSessionId: string };

/**
 * Continue a terminal session as a Quewd chat: a new session for the
 * person's paired agent that loads the terminal conversation on its first
 * message. Never touches the terminal process or its transcript.
 */
export function createContinueHere(onOpened: (sessionId: string) => void) {
  const agents = useAgentsQuery();
  const runtimes = useRunnableHarnessDirectoryQuery();
  const [pending, setPending] = createSignal(false);
  const [failed, setFailed] = createSignal(false);

  const agentFor = (session: TerminalSession) =>
    queryReadyGate(agents) && queryReadyGate(runtimes)
      ? continueAgentFor(session.source, agents.data, runtimes.data)
      : undefined;

  const start = async (session: TerminalSession, botId: string) => {
    if (pending() || session.working) return;
    setPending(true);
    setFailed(false);
    const request: ResumeRequest = continueRequest(session, botId, uuidv7());
    const result = await agentHarnessServiceClient.create(request);
    setPending(false);
    if (result.isErr()) {
      setFailed(true);
      return;
    }
    onOpened(result.value.session.id);
  };

  return { agentFor, start, pending, failed };
}
