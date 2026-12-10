import { describe, expect, it } from 'vitest';
import { buildNeedsYou, type NeedsYouNotification } from './needs-you';

let next = 0;
const note = (
  event: string,
  entity: string,
  overrides: Partial<NeedsYouNotification> = {}
): NeedsYouNotification => ({
  id: `n${next++}`,
  entity_id: entity,
  entity_type: 'channel',
  notification_event_type: event,
  state: 'unseen',
  created_at: `2026-12-10T10:0${next % 10}:00Z`,
  notification_metadata: { content: { messageContent: `about ${entity}` } },
  ...overrides,
});

describe('what needs you', () => {
  it('groups unread mentions, messages, email and tasks in a fixed order', () => {
    const groups = buildNeedsYou([
      note('new_email', 'mail-1', { entity_type: 'email_thread' }),
      note('task_assigned', 'task-1', { entity_type: 'task' }),
      note('channel_message_send', 'chan-1'),
      note('channel_mention', 'chan-2'),
    ]);
    expect(groups.map((group) => [group.kind, group.count])).toEqual([
      ['mentions', 1],
      ['messages', 1],
      ['email', 1],
      ['tasks', 1],
    ]);
  });

  it('leaves out read notifications and events that need nothing', () => {
    const groups = buildNeedsYou([
      note('channel_mention', 'chan-1', { state: 'seen' }),
      note('channel_message_send', 'chan-2', { state: 'done' }),
      note('channel_message_reaction', 'chan-3'),
    ]);
    expect(groups).toEqual([]);
  });

  it('lists each thread once, newest notification first', () => {
    const groups = buildNeedsYou([
      note('channel_message_send', 'chan-1', {
        created_at: '2026-12-10T09:00:00Z',
      }),
      note('channel_message_send', 'chan-2', {
        created_at: '2026-12-10T11:00:00Z',
      }),
      note('channel_message_send', 'chan-1', {
        created_at: '2026-12-10T12:00:00Z',
        notification_metadata: { content: { messageContent: 'latest' } },
      }),
    ]);
    expect(groups).toHaveLength(1);
    expect(
      groups[0]?.items.map((entry) => [
        entry.notification.entity_id,
        entry.label,
      ])
    ).toEqual([
      ['chan-1', 'latest'],
      ['chan-2', 'about chan-2'],
    ]);
  });
});
