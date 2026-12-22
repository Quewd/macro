import { createQueryKeys } from '@lukemorales/query-key-factory';

export const quipsKeys = createQueryKeys('quips', {
  feed: (tab: string) => [tab],
  thread: (id: string) => [id],
  profile: (who: string) => [who],
  profileQuips: (who: string, tab: string) => [who, tab],
  tag: (tag: string) => [tag],
  search: (query: string) => [query],
  discover: null,
  notifications: null,
  unread: null,
  reports: null,
  feeds: null,
});
