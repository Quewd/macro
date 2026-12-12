import type { ChannelEntity } from '@entity';
import { describe, expect, it } from 'vitest';
import { filterInbox, type InboxFilterSources } from './inbox-filter';

const channel = (id: string, channelType = 'public') =>
  ({ id, channelType }) as unknown as ChannelEntity;

const sources = (
  overrides: Partial<InboxFilterSources> = {}
): InboxFilterSources => ({
  recents: [channel('a'), channel('b', 'direct_message'), channel('c')],
  unread: [],
  starred: [],
  isUnread: () => false,
  isMentioned: () => false,
  ...overrides,
});
const ids = (channels: ChannelEntity[]) => channels.map(({ id }) => id);

describe('filterInbox', () => {
  it('lists every recent conversation under All', () => {
    expect(ids(filterInbox('all', sources()))).toEqual(['a', 'b', 'c']);
  });

  it('lists unread conversations past the loaded recents, once each', () => {
    const found = filterInbox(
      'unread',
      sources({
        unread: [channel('c'), channel('old')],
        isUnread: (id) => id === 'c' || id === 'old',
      })
    );
    expect(ids(found)).toEqual(['c', 'old']);
  });

  it('keeps the open conversation once it is read', () => {
    expect(ids(filterInbox('unread', sources({ keptId: 'b' })))).toEqual(['b']);
  });

  it('lists starred conversations, loaded or not', () => {
    const starred = [channel('old'), channel('c')];
    expect(ids(filterInbox('starred', sources({ starred })))).toEqual([
      'c',
      'old',
    ]);
  });

  it('lists only unread mentions under Mentions', () => {
    const found = filterInbox(
      'mentions',
      sources({ isUnread: () => true, isMentioned: (id) => id === 'a' })
    );
    expect(ids(found)).toEqual(['a']);
  });

  it('splits direct messages from channels', () => {
    expect(ids(filterInbox('direct_messages', sources()))).toEqual(['b']);
    expect(ids(filterInbox('channels', sources()))).toEqual(['a', 'c']);
  });
});
