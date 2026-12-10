import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { afterEach, expect, it, vi } from 'vitest';

const openWithSplit = vi.fn();
const entities = [
  {
    type: 'agent_session',
    id: 's1',
    name: 'Fix the phone menu',
    ownerId: 'u1',
    updatedAt: 2,
    createdAt: 1,
  },
  {
    type: 'chat',
    id: 'c1',
    name: 'Draft the promo',
    ownerId: 'u1',
    updatedAt: 1,
    createdAt: 1,
  },
  {
    type: 'chat',
    id: 'other',
    name: 'Someone else',
    ownerId: 'u2',
    updatedAt: 3,
    createdAt: 1,
  },
];

vi.mock('@core/context/user', () => ({ useUserId: () => () => 'u1' }));
vi.mock('@components/app/split-layout/layout', () => ({
  useSplitLayout: () => ({ openWithSplit }),
}));
vi.mock('@queries/soup/items', () => ({
  useSoupItemsQuery: () => ({ isPending: false, data: { entities } }),
}));

const { MobileWebRecents } = await import('./MobileWebRecents');

afterEach(() => {
  cleanup();
  openWithSplit.mockClear();
});

it("lists the person's own chats and sessions, newest first", () => {
  render(() => <MobileWebRecents onPick={() => {}} />);
  const rows = screen
    .getAllByRole('button')
    .map((row) => row.textContent?.trim());
  expect(rows).toEqual(['Fix the phone menu', 'Draft the promo']);
});

it('opens the picked conversation and closes the menu', () => {
  const onPick = vi.fn();
  render(() => <MobileWebRecents onPick={onPick} />);
  fireEvent.click(screen.getByRole('button', { name: 'Fix the phone menu' }));
  expect(onPick).toHaveBeenCalledOnce();
  expect(openWithSplit).toHaveBeenCalledWith(
    { type: 'agent', id: 's1' },
    { referredFrom: 'sidebar' }
  );
  fireEvent.click(screen.getByRole('button', { name: 'Draft the promo' }));
  expect(openWithSplit).toHaveBeenLastCalledWith(
    { type: 'chat', id: 'c1' },
    { referredFrom: 'sidebar' }
  );
});
