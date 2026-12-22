import { createQueryKeys } from '@lukemorales/query-key-factory';
import type { QuoteArgs } from './orders';

export const orderKeys = createQueryKeys('marketplace-orders', {
  list: null,
  detail: (id: string) => [id],
  quote: (args: QuoteArgs) => [args],
});
