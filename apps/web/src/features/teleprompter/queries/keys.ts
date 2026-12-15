import { createQueryKeys } from '@lukemorales/query-key-factory';

export const teleprompterKeys = createQueryKeys('teleprompter', {
  scripts: (userId: string) => [userId],
  displays: null,
});
