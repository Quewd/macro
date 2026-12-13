import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { afterEach, expect, it, vi } from 'vitest';

const openWithSplit = vi.fn();
const entities = [
  {
    type: 'agent_session',
    id: 's1',
    name: 'Fix the phone menu',
    ownerId: 'u1',
    status: 'ready',
    turnState: 'idle',
    updatedAt: Date.now() - 2 * 60 * 60_000,
    createdAt: new Date(2026, 11, 12, 13, 0).getTime(),
  },
  {
    type: 'chat',
    id: 'c1',
    name: 'Draft the promo',
    ownerId: 'u1',
    updatedAt: Date.now() - 48 * 60 * 60_000,
    createdAt: new Date(2026, 11, 10, 9, 5).getTime(),
  },
  {
    type: 'chat',
    id: 'other',
    name: 'Someone else',
    ownerId: 'u2',
    updatedAt: Date.now(),
    createdAt: 1,
  },
];

vi.mock('@core/context/user', () => ({ useUserId: () => () => 'u1' }));
vi.mock('@components/app/split-layout/layout', () => ({
  useSplitLayout: () => ({ openWithSplit }),
}));
const notifications = vi.fn((): unknown[] => []);
vi.mock('@components/app/GlobalAppState', () => ({
  useGlobalNotificationSource: () => ({
    notifications,
    // The source groups notifications by `type@id`, as the app's does.
    notificationsByEntity: () => {
      const grouped: Record<string, unknown[]> = {};
      for (const n of notifications() as {
        entity_type: string;
        entity_id: string;
      }[]) {
        const key = `${n.entity_type}@${n.entity_id}`;
        grouped[key] = [...(grouped[key] ?? []), n];
      }
      return grouped;
    },
  }),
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
  expect(rows).toEqual([
    '12.12.26 Fix the phone menu1:00PM',
    '12.10.26 Draft the promo9:05AM',
  ]);
});

it('opens the picked conversation and closes the menu', () => {
  const onPick = vi.fn();
  render(() => <MobileWebRecents onPick={onPick} />);
  fireEvent.click(screen.getByRole('button', { name: /Fix the phone menu/ }));
  expect(onPick).toHaveBeenCalledOnce();
  expect(openWithSplit).toHaveBeenCalledWith(
    { type: 'agent', id: 's1' },
    { referredFrom: 'sidebar' }
  );
  fireEvent.click(screen.getByRole('button', { name: /Draft the promo/ }));
  expect(openWithSplit).toHaveBeenLastCalledWith(
    { type: 'chat', id: 'c1' },
    { referredFrom: 'sidebar' }
  );
});

it('lifts an unread conversation to the top, without a wait clock', () => {
  notifications.mockReturnValue([
    {
      entity_id: 'c1',
      entity_type: 'chat',
      state: 'unseen',
      created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
      notification_metadata: { tag: 'new_message' },
    },
  ]);
  const view = render(() => <MobileWebRecents onPick={() => {}} />);
  expect(screen.getAllByRole('button')[0].textContent).toContain(
    'Draft the promo'
  );
  expect(view.container.querySelector('[data-waiting-clock]')).toBeNull();
  notifications.mockReturnValue([]);
});

it('draws only a chat that waits for a reply in blue, not one idle for days', () => {
  render(() => <MobileWebRecents onPick={() => {}} />);
  const blue = (name: RegExp) =>
    screen.getByRole('button', { name }).querySelector('.text-accent') !== null;
  expect(blue(/Fix the phone menu/)).toBe(true);
  expect(blue(/Draft the promo/)).toBe(false);
});
