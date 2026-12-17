import { createQueryKeys } from '@lukemorales/query-key-factory';

export const quipsKeys = createQueryKeys('quips', {
  feed: (tab: string) => [tab],
  thread: (id: string) => [id],
  profile: (who: string) => [who],
  profileQuips: (who: string) => [who],
});
