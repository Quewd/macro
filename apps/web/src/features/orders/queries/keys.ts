import type { QuoteArgs } from './orders';
import { createQueryKeys } from '@lukemorales/query-key-factory';

export const orderKeys = createQueryKeys('marketplace-orders', {
  list: null,
  detail: (id: string) => [id],
  quote: (args: QuoteArgs) => [args],
});
