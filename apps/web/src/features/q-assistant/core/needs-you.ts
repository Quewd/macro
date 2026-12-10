/**
 * What needs the person, from notifications the app already has: unread
 * mentions, messages, email and tasks. Q's thread shows it above the
 * conversation. Pure, so it is tested without the notification feed.
 */

export type NeedsYouKind = 'mentions' | 'messages' | 'email' | 'tasks';

export const NEEDS_YOU_KINDS: readonly NeedsYouKind[] = [
  'mentions',
  'messages',
  'email',
  'tasks',
];

/** The fields of a notification this reads. */
export type NeedsYouNotification = {
  id: string;
  entity_id: string;
  entity_type: string;
  notification_event_type: string;
  state: string;
  created_at: string;
  notification_metadata?: unknown;
};

export type NeedsYouItem<T extends NeedsYouNotification> = {
  kind: NeedsYouKind;
  label: string | undefined;
  notification: T;
};

export type NeedsYouGroup<T extends NeedsYouNotification> = {
  kind: NeedsYouKind;
  /** Distinct threads in this group. */
  count: number;
  /** Newest first. */
  items: NeedsYouItem<T>[];
};

const KIND_BY_EVENT: Record<string, NeedsYouKind> = {
  channel_mention: 'mentions',
  document_mention: 'mentions',
  mentioned_in_document_comment: 'mentions',
  agent_session_mentioned: 'mentions',
  channel_message_send: 'messages',
  channel_message_reply: 'messages',
  external_chat_message: 'messages',
  new_email: 'email',
  task_assigned: 'tasks',
  reminder: 'tasks',
};

export function needsYouKind(eventType: string): NeedsYouKind | undefined {
  return Object.hasOwn(KIND_BY_EVENT, eventType)
    ? KIND_BY_EVENT[eventType]
    : undefined;
}

const LABEL_FIELDS = [
  'subject',
  'title',
  'taskTitle',
  'taskName',
  'documentName',
  'channelName',
  'threadName',
  'messageContent',
  'snippet',
  'name',
];

/** A short line for the item, from whatever its metadata carries. */
export function needsYouLabel(metadata: unknown): string | undefined {
  if (!metadata || typeof metadata !== 'object') return undefined;
  const content = (metadata as { content?: unknown }).content;
  if (!content || typeof content !== 'object') return undefined;
  for (const field of LABEL_FIELDS) {
    const value = (content as Record<string, unknown>)[field];
    if (typeof value === 'string' && value.trim()) {
      const line = value.trim().replace(/\s+/g, ' ');
      return line.length > 80 ? `${line.slice(0, 79)}…` : line;
    }
  }
  return undefined;
}

/**
 * Unread notifications grouped by what they ask of the person, one item per
 * thread (its newest notification), groups in a fixed order, empty ones left
 * out.
 */
export function buildNeedsYou<T extends NeedsYouNotification>(
  notifications: readonly T[]
): NeedsYouGroup<T>[] {
  const newest = new Map<string, NeedsYouItem<T>>();
  for (const notification of notifications) {
    if (notification.state !== 'unseen') continue;
    const kind = needsYouKind(notification.notification_event_type);
    if (!kind) continue;
    const key = `${kind}|${notification.entity_type}|${notification.entity_id}`;
    const seen = newest.get(key);
    if (seen && seen.notification.created_at >= notification.created_at)
      continue;
    newest.set(key, {
      kind,
      label: needsYouLabel(notification.notification_metadata) ?? seen?.label,
      notification,
    });
  }
  return NEEDS_YOU_KINDS.flatMap((kind) => {
    const items = [...newest.values()]
      .filter((item) => item.kind === kind)
      .sort((a, b) =>
        b.notification.created_at.localeCompare(a.notification.created_at)
      );
    return items.length ? [{ kind, count: items.length, items }] : [];
  });
}
