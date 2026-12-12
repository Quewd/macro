import type { ChannelEntity } from '@entity';
import { isDirectMessage } from '../utils';

/** What the one-list inbox shows. */
export const INBOX_FILTERS = [
  'all',
  'unread',
  'starred',
  'mentions',
  'direct_messages',
  'channels',
] as const;

export type InboxFilter = (typeof INBOX_FILTERS)[number];

export type InboxFilterSources = {
  recents: readonly ChannelEntity[];
  /** Every unread conversation, past the loaded recents. */
  unread: readonly ChannelEntity[];
  starred: readonly ChannelEntity[];
  isUnread: (channelId: string) => boolean;
  isMentioned: (channelId: string) => boolean;
  /** The open conversation: reading it doesn't take it out of the list. */
  keptId?: string;
};

/**
 * Whether the loaded recents are all a filter needs. The other filters take
 * their conversations from lists of their own, so they don't page recents.
 */
export function pagesRecents(filter: InboxFilter) {
  return (
    filter === 'all' || filter === 'direct_messages' || filter === 'channels'
  );
}

/** The conversations under a filter, recents first and in their order. */
export function filterInbox(
  filter: InboxFilter,
  sources: InboxFilterSources
): ChannelEntity[] {
  const from = (
    extra: readonly ChannelEntity[],
    matches: (channel: ChannelEntity) => boolean
  ) => {
    const listed = new Map<string, ChannelEntity>();
    for (const channel of [...sources.recents, ...extra]) {
      if (!listed.has(channel.id) && matches(channel))
        listed.set(channel.id, channel);
    }
    return [...listed.values()];
  };

  if (filter === 'unread') {
    return from(
      sources.unread,
      ({ id }) => sources.isUnread(id) || id === sources.keptId
    );
  }
  if (filter === 'mentions') {
    return from(
      sources.unread,
      ({ id }) => sources.isMentioned(id) || id === sources.keptId
    );
  }
  if (filter === 'starred') {
    const starred = new Set(sources.starred.map((channel) => channel.id));
    return from(sources.starred, ({ id }) => starred.has(id));
  }
  if (filter === 'direct_messages') return from([], isDirectMessage);
  if (filter === 'channels')
    return from([], (channel) => !isDirectMessage(channel));
  return [...sources.recents];
}
