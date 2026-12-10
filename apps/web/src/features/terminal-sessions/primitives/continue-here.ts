import { useAgentsQuery } from '@queries/agents/agents';
import { queryReadyGate } from '@queries/gate';
import { useRunnableHarnessDirectoryQuery } from '@queries/harnesses/harnesses';
import { agentHarnessServiceClient } from '@service-agent-harness/client';
import type { CreateAgentSessionRequest } from '@service-agent-harness/generated/schemas';
import { createResource, createSignal } from 'solid-js';
import { v7 as uuidv7 } from 'uuid';
import type { TerminalSession } from '../core/bridge';
import { continueAgentFor, continueRequest } from '../core/continue';
import { bridgeClient } from '../core/live';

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
  // The helpers paired on this Mac, so only an agent that runs here is picked.
  const [helpers] = createResource(() => bridgeClient().computer());
  const [pending, setPending] = createSignal(false);
  // The session whose last try failed; other sessions show no error.
  const [failedId, setFailedId] = createSignal<string>();

  const agentFor = (session: TerminalSession) => {
    const here = helpers();
    return here && queryReadyGate(agents) && queryReadyGate(runtimes)
      ? continueAgentFor(session.source, agents.data, runtimes.data, here)
      : undefined;
  };

  const failed = (session: TerminalSession) => failedId() === session.id;

  const start = async (session: TerminalSession, botId: string) => {
    if (pending() || session.working) return;
    setPending(true);
    setFailedId(undefined);
    const request: ResumeRequest = continueRequest(session, botId, uuidv7());
    const result = await agentHarnessServiceClient.create(request);
    setPending(false);
    if (result.isErr()) {
      setFailedId(session.id);
      return;
    }
    onOpened(result.value.session.id);
  };

  return { agentFor, start, pending, failed };
}
