import { createSignal } from 'solid-js';

/** The one turn state iQ reads from its session; the page sets it. */
const [turn, setTurn] = createSignal<'idle' | 'running'>('idle');

export { setTurn };

const session = {
  sessionId: () => '019a0000-0000-7000-8000-0000000000a1',
  turn,
};
export const useAgentSession = () => session;
export const useOptionalAgentSession = () => session;
