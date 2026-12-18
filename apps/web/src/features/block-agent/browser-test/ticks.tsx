import '@app/index.css';
import { StaticMarkdownContext } from '@core/component/LexicalMarkdown/component/core/StaticMarkdown';
import { UserContextProvider } from '@core/context/user';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import type { FoldedMessage } from '@service-agent-fold/generated/types';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { render } from 'solid-js/web';
import { Transcript } from '../component/Transcript';
import { session, showTranscript } from './session';

document.documentElement.dataset.touchDevice = String(isTouchDevice());

const message = (
  turn: number,
  author: 'user' | 'agent',
  text: string
): FoldedMessage => ({
  agentSessionId: session.sessionId(),
  key: `${turn}:${author}`,
  turn,
  author:
    author === 'user'
      ? { kind: 'user', userId: session.userId() }
      : { kind: 'agent' },
  parts: [{ kind: 'text', text }],
  requestId: null,
  stop: author === 'agent' ? { kind: 'end_turn' } : null,
  pending: false,
  segments: [],
  phase: null,
  postedAt: null,
});

/** `?turns=N` turns of a prompt and a reply: 2N messages. */
const turns = Number(new URLSearchParams(location.search).get('turns') ?? 250);
const paragraph =
  'The agent explains what it found in a few sentences, long enough to wrap across several lines of the transcript.';
const messages = Array.from({ length: turns }, (_, index) => [
  message(
    index,
    'user',
    `Question number ${index + 1}: what changed in file ${index}?`
  ),
  message(index, 'agent', `${paragraph}\n\n${paragraph}`),
]).flat();
showTranscript(messages, 'idle');

const root = document.getElementById('root');
if (!root) throw new Error('Fixture root missing');
render(
  () => (
    <QueryClientProvider client={new QueryClient()}>
      <UserContextProvider>
        <StaticMarkdownContext>
          <main class="flex h-dvh flex-col bg-surface">
            <Transcript />
          </main>
        </StaticMarkdownContext>
      </UserContextProvider>
    </QueryClientProvider>
  ),
  root
);
