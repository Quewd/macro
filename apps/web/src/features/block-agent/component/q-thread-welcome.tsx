import { ChatTipsSection } from '@app/features/home/chat-tips';
import { RecentSessionsSection } from '@app/features/home/home-recent-sessions';
import type { JSX } from 'solid-js';
import { Show } from 'solid-js';
import { useAgentSession } from '../context/AgentSessionContext';

/** A loaded, idle thread with no message yet; never one still loading. */
export function qThreadIsEmpty(thread: {
  pending: boolean;
  loaded: boolean;
  turn: string;
  messages: number;
}): boolean {
  return (
    !thread.pending &&
    thread.loaded &&
    thread.turn === 'idle' &&
    thread.messages === 0
  );
}

/**
 * iQ's own thread before its first message opens as Home and a new chat do:
 * recent sessions to go back to, then the chat tips (site audit #15). Once the
 * thread has a message, or while it is still loading, the transcript shows.
 */
export function QThreadWelcome(props: {
  topClearance?: number;
  children: JSX.Element;
}) {
  const { messages, metadata, pending, session, turn } = useAgentSession();
  const empty = () =>
    qThreadIsEmpty({
      pending: pending(),
      // The session row lingers across a thread switch; metadata is cleared
      // with the messages and comes back with them, so it marks a real load.
      loaded: session() !== undefined && metadata() !== undefined,
      turn: turn(),
      messages: messages().length,
    });
  return (
    <Show when={empty()} fallback={props.children}>
      <div
        data-q-thread-welcome=""
        class="min-h-0 flex-1 overflow-y-auto"
        style={{ 'padding-top': `${props.topClearance ?? 0}px` }}
      >
        <div class="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pb-6 pt-6 md:pt-10">
          <RecentSessionsSection />
          <ChatTipsSection />
        </div>
      </div>
    </Show>
  );
}
