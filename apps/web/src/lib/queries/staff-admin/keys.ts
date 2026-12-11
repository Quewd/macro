import { createQueryKeys } from '@lukemorales/query-key-factory';

export const staffAdminKeys = createQueryKeys('staffAdmin', {
  users: (query: string) => [query],
  aiUsage: (days: number) => [days],
  paypalSubscriptions: null,
});
