import type { SessionMergesResponse } from '@service-agent-harness/generated/schemas';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MergedChatsNotice } from './MergedChatsNotice';

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  undo: vi.fn(async () => {}),
  failure: vi.fn(),
  read: vi.fn(),
  merges: undefined as SessionMergesResponse | undefined,
}));
vi.mock('@components/app/split-layout/layout', () => ({
  useSplitLayout: () => ({ openWithSplit: mocks.open }),
}));
vi.mock('@core/context/user', () => ({ useUserId: () => () => 'me' }));
vi.mock('@core/component/Toast/Toast', () => ({
  toast: { failure: mocks.failure },
}));
vi.mock('@queries/agent-session/entity-mutations', () => ({
  undoAgentSessionMerges: mocks.undo,
}));
vi.mock('@queries/agent-session/merges', () => ({
  useSessionMergesQuery: (id: () => string | undefined) => {
    mocks.read(id());
    return { isSuccess: true, data: mocks.merges };
  },
}));

const chat = (sessionId: string, name: string) => ({
  sessionId,
  name,
  mergedAt: '2026-12-12T13:00:00Z',
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.merges = {
    mergedIn: [chat('a', 'Header colour'), chat('b', 'Header size')],
  };
});
afterEach(cleanup);

it('names every merged chat and opens the one chosen', () => {
  render(() => <MergedChatsNotice session={{ id: 's', ownerId: 'me' }} />);
  expect(screen.getByText('Merged into this chat:')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Header colour' })).toBeTruthy();
  const link = screen.getByRole('button', { name: 'Header size' });
  fireEvent.mouseDown(link, { button: 0 });
  fireEvent.mouseUp(link, { button: 0 });
  fireEvent.click(link);
  expect(mocks.open.mock.calls[0]?.[0]).toEqual({ type: 'agent', id: 'b' });
});

it('undoes the merge in one press and says when that failed', async () => {
  mocks.undo.mockRejectedValueOnce(new Error('offline'));
  render(() => <MergedChatsNotice session={{ id: 's', ownerId: 'me' }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Undo merge' }));
  expect(mocks.undo).toHaveBeenCalledExactlyOnceWith('s');
  await vi.waitFor(() => expect(mocks.failure).toHaveBeenCalledOnce());
});

it("shows nothing for another person's chat or one with no merges", () => {
  const other = render(() => (
    <MergedChatsNotice session={{ id: 's', ownerId: 'someone' }} />
  ));
  expect(other.container.textContent).toBe('');
  expect(mocks.read).toHaveBeenCalledWith(undefined);
  cleanup();
  mocks.merges = { mergedIn: [] };
  const none = render(() => (
    <MergedChatsNotice session={{ id: 's', ownerId: 'me' }} />
  ));
  expect(none.container.textContent).toBe('');
});
