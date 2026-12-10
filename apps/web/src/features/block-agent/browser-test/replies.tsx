/**
 * Agent replies at rest: the action row (Copy, Try again, time on hover),
 * a long prompt folded behind Show more, and reply markdown (prose, a code
 * block, a two-cell table). `?failed` ends the transcript in a failed turn;
 * `?doc` renders a document-theme code block, which keeps its line gutter.
 */
import '@app/index.css';
import {
  StaticMarkdown,
  StaticMarkdownContext,
} from '@core/component/LexicalMarkdown/component/core/StaticMarkdown';
import { theme } from '@core/component/LexicalMarkdown/theme';
import { UserContextProvider } from '@core/context/user';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import type {
  FoldedMessage,
  MessagePart,
} from '@service-agent-fold/generated/types';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { Show } from 'solid-js';
import { render } from 'solid-js/web';
import { Transcript } from '../component/Transcript';
import { session, showTranscript } from './session';

document.documentElement.dataset.touchDevice = String(isTouchDevice());
const params = new URLSearchParams(location.search);

/** What Try again issued, for the checks to read. */
const issued: unknown[] = [];
Object.assign(window, { issued });
Object.assign(session, {
  issue: async (action: unknown) => {
    issued.push(action);
    return { isErr: () => false };
  },
});

const message = (
  turn: number,
  author: 'user' | 'agent',
  parts: MessagePart[],
  stop: FoldedMessage['stop'] = author === 'agent' ? { kind: 'end_turn' } : null
): FoldedMessage => ({
  agentSessionId: session.sessionId(),
  key: `${turn}:${author}`,
  turn,
  author:
    author === 'user'
      ? { kind: 'user', userId: session.userId() }
      : { kind: 'agent' },
  parts,
  requestId: null,
  stop,
  pending: false,
  segments: [],
  phase: null,
  postedAt: '2026-12-10T13:26:00Z',
});

const longPrompt = Array.from(
  { length: 30 },
  (_, index) =>
    `log line ${index + 1}: worker finished step ${index + 1} of the import`
).join('\n');
const markdown = [
  'Here is what the fold does. It reads the log once and turns each frame into a message the transcript can show, so a reply reads the same after a reload as it did while it streamed.',
  '```ts\nexport function fold(log: Frame[]): Message[] {\n  const out: Message[] = [];\n  for (const frame of log) out.push(toMessage(frame));\n  return out;\n}\n```',
  '| Step | Time |\n| --- | --- |\n| Read | 12 ms |\n| Fold | 3 ms |',
  'That is the whole loop.',
].join('\n\n');

const messages: FoldedMessage[] = [
  message(0, 'user', [{ kind: 'text', text: 'What does the fold do?' }]),
  message(1, 'agent', [
    {
      kind: 'text',
      text: 'It turns the session log into messages. Ask me for the details and I will walk through the loop.',
    },
  ]),
  message(2, 'user', [{ kind: 'text', text: longPrompt }]),
  params.has('failed')
    ? message(3, 'agent', [{ kind: 'text', text: '' }], {
        kind: 'failed',
        message:
          'runtime error: upstream model returned 529 overloaded_error (request id req_0123)',
        notice: null,
      })
    : message(3, 'agent', [{ kind: 'text', text: markdown }]),
];
showTranscript(messages, params.has('failed') ? 'failed' : 'idle');

const DOC_CODE =
  '```rust\nfn fold(log: &[Frame]) -> Vec<Message> {\n    log.iter().map(Message::from).collect()\n}\n```';

const root = document.getElementById('root');
if (!root) throw new Error('Fixture root missing');
render(
  () => (
    <QueryClientProvider client={new QueryClient()}>
      <UserContextProvider>
        <StaticMarkdownContext>
          <Show
            when={params.has('doc')}
            fallback={
              <main class="flex h-dvh flex-col bg-surface">
                <Transcript />
              </main>
            }
          >
            <main class="bg-surface p-8 text-ink" data-testid="doc">
              <StaticMarkdown markdown={DOC_CODE} theme={theme} />
            </main>
          </Show>
        </StaticMarkdownContext>
      </UserContextProvider>
    </QueryClientProvider>
  ),
  root
);
