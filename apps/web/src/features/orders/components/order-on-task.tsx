import { t } from '@app/lib/i18n';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { Button } from '@ui/components/Button';
import { Show } from 'solid-js';
import type { OrderView } from '../core/orders-model';
import { orderContent } from '../order-navigation';
import { useOrderQuery, useTaskOrder } from '../queries/orders';
import { BriefWaiting } from './brief-waiting';
import { OrderExtension } from './order-extension';
import { OrderActivityCard, OrderHeaderCard } from './order-stack';

/**
 * The order a task carries, on the task page, drawn as legacy's task desk
 * drew an order: the header card (other party, status, expected date,
 * countdown), the seller's brief controls, then the order activity rail.
 */
function OrderOnTask(props: { order: OrderView }) {
  const layout = useSplitLayout();
  const detail = useOrderQuery(() => props.order.id);
  return (
    <div class="flex w-full flex-col gap-2" data-testid="task-order">
      <OrderHeaderCard
        order={props.order}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => layout.openWithSplit(orderContent(props.order.id))}
            data-testid="task-order-open"
          >
            {t('orders.openOrder')}
          </Button>
        }
      />
      <BriefWaiting order={props.order} />
      <OrderExtension order={props.order} />
      <Show when={!detail.isPending && detail.data}>
        {(order) => (
          <OrderActivityCard
            order={order()}
            renderDelivery={(entry) => (
              <Show when={entry.delivery.files.length > 0}>
                <p
                  class="truncate text-ink-muted text-xs"
                  data-testid="task-order-version"
                >
                  {entry.delivery.files.map((file) => file.name).join(', ')}
                </p>
              </Show>
            )}
          />
        )}
      </Show>
    </div>
  );
}

/** The task's order panel, when the task carries an order. */
export function TaskOrderPanel(props: { taskId: string }) {
  const order = useTaskOrder(() => props.taskId);
  return (
    <Show when={order()}>{(found) => <OrderOnTask order={found()} />}</Show>
  );
}
