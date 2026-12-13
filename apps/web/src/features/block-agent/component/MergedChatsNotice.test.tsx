import type { SessionMergesResponse } from '@service-agent-harness/generated/schemas';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MergedChatsNotice } from './MergedChatsNotice';

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  undo: vi.fn(async () => {}),
  answer: vi.fn(async () => true),
  failure: vi.fn(),
  alert: vi.fn(),
  read: vi.fn(),
  merges: undefined as SessionMergesResponse | undefined,
}));
vi.mock('@components/app/split-layout/layout', () => ({
  useSplitLayout: () => ({ openWithSplit: mocks.open }),
}));
vi.mock('@core/context/user', () => ({ useUserId: () => () => 'me' }));
vi.mock('@core/component/Toast/Toast', () => ({
  toast: { failure: mocks.failure, alert: mocks.alert },
}));
vi.mock('@queries/agent-session/entity-mutations', () => ({
  answerAgentSessionMerge: mocks.answer,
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

const suggestion = {
  id: 'ask-1',
  sessionId: 'a',
  name: 'Header colour',
  createdAt: '2026-12-08T17:00:00Z',
};

it('asks about a past chat by name and date, and only an answer does anything', async () => {
  mocks.merges = { mergedIn: [], suggestion };
  const view = render(() => (
    <MergedChatsNotice session={{ id: 's', ownerId: 'me' }} />
  ));
  expect(view.container.textContent).toContain(
    'This looks like what you were working on in Header colour (12.08.26). Merge them?'
  );
  expect(mocks.answer).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
  expect(mocks.answer).toHaveBeenCalledExactlyOnceWith('s', suggestion, true);
  await vi.waitFor(() =>
    expect(screen.getByRole('button', { name: 'No' })).toHaveProperty(
      'disabled',
      false
    )
  );
  expect(mocks.alert).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'No' }));
  expect(mocks.answer).toHaveBeenLastCalledWith('s', suggestion, false);
});

it('says when the past chat could no longer be merged, or the answer was lost', async () => {
  mocks.merges = { mergedIn: [], suggestion };
  render(() => <MergedChatsNotice session={{ id: 's', ownerId: 'me' }} />);
  mocks.answer.mockResolvedValueOnce(false);
  fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
  await vi.waitFor(() => expect(mocks.alert).toHaveBeenCalledOnce());
  mocks.answer.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(await screen.findByRole('button', { name: 'No' }));
  await vi.waitFor(() => expect(mocks.failure).toHaveBeenCalledOnce());
});

it("never asks in another person's chat", () => {
  mocks.merges = { mergedIn: [], suggestion };
  const other = render(() => (
    <MergedChatsNotice session={{ id: 's', ownerId: 'someone' }} />
  ));
  expect(other.container.textContent).toBe('');
});
