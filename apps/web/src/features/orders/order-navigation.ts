import type { SplitLocation } from '@app/lib/split-router';
import { paneRoute } from '@app/routes/app-route';
import type { SplitContent } from '@components/app/split-layout/layoutManager';

/** One order in a pane, with its durable `/app/orders/:id` route. */
export function orderContent(orderId: string): SplitContent {
  const location: SplitLocation = {
    route: paneRoute({ id: 'view-order', params: { orderId } }),
  };
  return {
    type: 'component',
    id: 'order',
    params: { orderId },
    entryMetadata: location,
  };
}
