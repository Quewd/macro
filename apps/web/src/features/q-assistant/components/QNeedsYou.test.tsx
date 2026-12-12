import type { NotificationSource } from '@notifications/notification-source';
import { cleanup, render } from '@solidjs/testing-library';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@app/signal/splitLayout', () => ({ globalSplitManager: () => null }));
vi.mock('@components/app/split-layout/layoutUtils', () => ({
  useSplitPanel: () => undefined,
}));
vi.mock('@notifications/notification-navigation', () => ({
  openNotification: vi.fn(),
}));

import { QNeedsYou } from './QNeedsYou';

afterEach(cleanup);

const source = (notifications: unknown[]) =>
  ({
    notifications: () => notifications,
    markAsRead: vi.fn(),
  }) as unknown as NotificationSource;

const mention = (id: string) => ({
  id,
  entity_id: id,
  entity_type: 'channel',
  notification_event_type: 'channel_mention',
  state: 'unseen',
  created_at: '2026-12-12T10:00:00Z',
});

it('shows nothing at all when nothing needs the person', () => {
  const view = render(() => <QNeedsYou notificationSource={source([])} />);
  expect(view.container.textContent).toBe('');
  expect(view.container.querySelector('button')).toBeNull();
});

it('shows one word bubble with the count when something does', () => {
  const view = render(() => (
    <QNeedsYou notificationSource={source([mention('a'), mention('b')])} />
  ));
  const bubble = view.container.querySelector('[data-q-needs-you]');
  expect(bubble?.getAttribute('aria-label')).toBe('Needs you: 2');
  expect(bubble?.textContent).toContain('2');
});
