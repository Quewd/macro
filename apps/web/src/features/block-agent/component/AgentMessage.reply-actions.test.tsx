import type {
  FoldedMessage,
  MessagePart,
  TurnState,
} from '@service-agent-fold/generated/types';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Message } from './AgentMessage';
import { promptActionOf } from './prompt-action';

const mocks = vi.hoisted(() => ({
  issue: vi.fn(),
  messages: (): FoldedMessage[] => [],
  turn: (): string => 'idle',
}));

vi.mock('../context/AgentSessionContext', () => {
  const session = {
    issue: (...args: unknown[]) => mocks.issue(...args),
    messages: () => mocks.messages(),
    turn: () => mocks.turn(),
    quoteSelection: () => undefined,
  };
  return {
    useOptionalAgentSession: () => session,
    useAgentSession: () => session,
  };
});
// Prose rendering is not under test; its text is enough.
vi.mock('./parts/TextPart', () => ({
  TextPart: (props: { text: string }) => <p>{props.text}</p>,
}));
vi.mock('@core/component/Toast/Toast', () => ({
  toast: { failure: vi.fn(), success: vi.fn() },
}));

const SESSION = '019a0000-0000-7000-8000-000000000001';
const message = (
  turn: number,
  author: 'user' | 'agent',
  parts: MessagePart[],
  stop: FoldedMessage['stop'] = author === 'agent' ? { kind: 'end_turn' } : null
): FoldedMessage => ({
  agentSessionId: SESSION,
  key: `${turn}:${author}`,
  turn,
  author:
    author === 'user'
      ? { kind: 'user', userId: 'macro|owner@example.com' }
      : { kind: 'agent' },
  parts,
  requestId: null,
  stop,
  pending: false,
  segments: [],
  phase: null,
  postedAt: '2026-12-10T13:26:00Z',
});

const prompt = message(0, 'user', [{ kind: 'text', text: 'Explain folds' }]);
const reply = message(1, 'agent', [
  { kind: 'text', text: 'First paragraph.' },
  { kind: 'text', text: 'Second paragraph.' },
]);

describe('agent reply actions', () => {
  const writeText = vi.fn(async (_text: string) => undefined);
  beforeEach(() => {
    mocks.issue.mockReset();
    mocks.issue.mockResolvedValue({ isErr: () => false });
    mocks.messages = () => [prompt, reply];
    mocks.turn = () => 'idle';
    writeText.mockClear();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
  });
  afterEach(cleanup);

  it('copies the reply text parts joined by a blank line', async () => {
    render(() => <Message message={reply} inFlight={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await vi.waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        'First paragraph.\n\nSecond paragraph.'
      )
    );
  });

  it('re-issues the previous prompt on Try again', () => {
    render(() => <Message message={reply} inFlight={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.issue).toHaveBeenCalledWith(
      promptActionOf('Explain folds', [])
    );
  });

  it('hides Try again while a turn is running', () => {
    const [turn, setTurn] = createSignal<TurnState>('running');
    mocks.turn = turn;
    render(() => <Message message={reply} inFlight={false} />);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    setTurn('idle');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('keeps the newest reply row visible and older ones on hover', () => {
    const older = message(1, 'agent', [{ kind: 'text', text: 'Old.' }]);
    const newer = message(3, 'agent', [{ kind: 'text', text: 'New.' }]);
    mocks.messages = () => [
      prompt,
      older,
      message(2, 'user', [{ kind: 'text', text: 'Again' }]),
      newer,
    ];
    render(() => (
      <>
        <Message message={older} inFlight={false} />
        <Message message={newer} inFlight={false} />
      </>
    ));
    const [oldRow, newRow] = screen.getAllByTestId('reply-footer');
    expect(oldRow!.className).toContain('group-hover/reply:visible');
    expect(newRow!.className).not.toContain('invisible');
  });

  it('shows the time on hover only, with the full date as its title', () => {
    render(() => <Message message={reply} inFlight={false} />);
    const time = screen.getByTestId('reply-footer').querySelector('time')!;
    expect(time.className).toContain('not-touch:invisible');
    expect(time.title).toMatch(/2026/);
  });

  it('offers Try again on a failed turn and keeps the detail', () => {
    const failed = message(1, 'agent', [{ kind: 'text', text: '' }], {
      kind: 'failed',
      message: 'runtime exploded',
      notice: null,
    } as unknown as FoldedMessage['stop']);
    mocks.messages = () => [prompt, failed];
    mocks.turn = () => 'failed';
    render(() => <Message message={failed} inFlight={false} />);
    expect(screen.getByText('Something went wrong.')).toBeTruthy();
    const buttons = screen.getAllByRole('button', { name: 'Try again' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]!);
    expect(mocks.issue).toHaveBeenCalledWith(
      promptActionOf('Explain folds', [])
    );
    fireEvent.click(screen.getByText('Something went wrong.'));
    expect(screen.getByText('runtime exploded')).toBeTruthy();
  });
});
