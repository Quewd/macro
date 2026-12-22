import { t } from '@app/lib/i18n';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { Badge } from '@ui/components/Badge';
import { Button } from '@ui/components/Button';
import { For, Show } from 'solid-js';
import { deliveryVersions, type OrderView } from '../core/orders-model';
import { orderContent } from '../order-navigation';
import { useOrderQuery, useTaskOrder } from '../queries/orders';
import { BriefWaiting } from './brief-waiting';
import {
  formatDate,
  formatDateTime,
  OrderStageTrack,
  OrderStatusBadge,
  orderPrice,
  otherPartyName,
  revisionRoundText,
} from './order-parts';

/**
 * The order a task carries, on the task page (legacy Quew task): who it is
 * for, where it stands, the price, the requirements, the deliveries as
 * versions and the revision rounds, with the way to the order itself.
 */
function OrderOnTask(props: { order: OrderView }) {
  const layout = useSplitLayout();
  const detail = useOrderQuery(() => props.order.id);
  const versions = () => deliveryVersions(detail.data?.deliveries ?? []);
  return (
    <section
      class="flex w-full flex-col gap-3 rounded-xl border border-edge-muted bg-panel p-4"
      data-testid="task-order"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-semibold text-ink text-sm">{t('orders.onTask')}</span>
        <span class="truncate text-ink-muted text-sm">
          {otherPartyName(props.order)} · {props.order.packageTitle}
        </span>
        <span
          class="ml-auto font-semibold text-ink text-sm tabular-nums"
          data-testid="task-order-price"
        >
          {orderPrice(props.order)}
        </span>
        <OrderStatusBadge status={props.order.status} />
      </div>
      <OrderStageTrack status={props.order.status} />
      <p class="flex flex-wrap gap-x-1 text-ink-muted text-xs">
        <Show
          when={props.order.dueAt}
          fallback={
            <Show when={props.order.status === 'awaiting_requirements'}>
              <span data-testid="task-order-waiting">
                {t('orders.requirementsWaiting')} ·
              </span>
            </Show>
          }
        >
          {(due) => (
            <span>{t('orders.due', { date: formatDate(due()) })} ·</span>
          )}
        </Show>
        <span data-testid="task-order-revisions">
          {revisionRoundText(props.order)}
        </span>
      </p>
      <BriefWaiting order={props.order} />
      <Show when={props.order.brief}>
        <div class="flex flex-col gap-1">
          <span class="font-semibold text-ink-muted text-xs">
            {t('orders.requirements')}
          </span>
          <p
            class="line-clamp-4 whitespace-pre-wrap text-ink text-sm"
            data-testid="task-order-requirements"
          >
            {props.order.brief}
          </p>
        </div>
      </Show>
      <Show when={versions().length > 0}>
        <ol class="flex flex-col gap-1" data-testid="task-order-versions">
          <For each={versions()}>
            {(version) => (
              <li class="flex items-center gap-2 text-sm">
                <span class="font-semibold text-ink">
                  {t('orders.version', { number: version.version })}
                </span>
                <Show when={version.latest}>
                  <Badge variant="accent">{t('orders.latestVersion')}</Badge>
                </Show>
                <span class="truncate text-ink-muted text-xs">
                  {formatDateTime(version.createdAt)}
                  <Show when={version.files.length > 0}>
                    {' '}
                    · {version.files.map((file) => file.name).join(', ')}
                  </Show>
                </span>
              </li>
            )}
          </For>
        </ol>
      </Show>
      <div class="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={() => layout.openWithSplit(orderContent(props.order.id))}
          data-testid="task-order-open"
        >
          {t('orders.openOrder')}
        </Button>
      </div>
    </section>
  );
}

/** The task's order panel, when the task carries an order. */
export function TaskOrderPanel(props: { taskId: string }) {
  const order = useTaskOrder(() => props.taskId);
  return (
    <Show when={order()}>{(found) => <OrderOnTask order={found()} />}</Show>
  );
}
