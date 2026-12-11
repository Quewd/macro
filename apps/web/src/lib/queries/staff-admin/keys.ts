import { createQueryKeys } from '@lukemorales/query-key-factory';

export const staffAdminKeys = createQueryKeys('staffAdmin', {
  users: (query: string, limit: number) => [query, limit],
  aiUsage: (days: number, limit: number) => [days, limit],
  paypalSubscriptions: (limit: number) => [limit],
});
