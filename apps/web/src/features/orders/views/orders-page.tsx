import { t } from '@app/lib/i18n';
import { useSplitDisplayName } from '@components/app/split-layout/layoutUtils';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { SplitPanel } from '@components/app/split-panel';
import { EmptyStatePanel } from '@ui/components/EmptyStatePanel';
import { For, Match, Show, Switch } from 'solid-js';
import {
  counterparty,
  formatDate,
  OrderStatusBadge,
  orderPrice,
} from '../components/order-parts';
import { type OrderView, sortOrders } from '../core/orders-model';
import { orderContent } from '../order-navigation';
import { useOrdersQuery } from '../queries/orders';

function OrderRow(props: { order: OrderView }) {
  const layout = useSplitLayout();
  return (
    <button
      type="button"
      onClick={() => layout.openWithSplit(orderContent(props.order.id))}
      class="flex w-full items-center gap-3 rounded-xl border border-edge-muted bg-panel px-4 py-3 text-left not-touch:hover:bg-hover"
      data-testid="order-row"
    >
      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="truncate font-semibold text-ink text-sm">
          {props.order.title}
        </span>
        <span class="truncate text-ink-muted text-xs">
          {props.order.packageTitle} · {counterparty(props.order)} ·{' '}
          {formatDate(props.order.createdAt)}
        </span>
      </div>
      <span class="shrink-0 text-ink text-sm tabular-nums">
        {orderPrice(props.order)}
      </span>
      <OrderStatusBadge status={props.order.status} />
    </button>
  );
}

function OrderSection(props: { title: string; orders: OrderView[] }) {
  return (
    <Show when={props.orders.length > 0}>
      <section class="flex flex-col gap-2">
        <h2 class="px-1 font-semibold text-ink-muted text-xs uppercase tracking-wide">
          {props.title}
        </h2>
        <For each={props.orders}>{(order) => <OrderRow order={order} />}</For>
      </section>
    </Show>
  );
}

/** /app/orders: what the person bought and what they sell, open ones first. */
export function OrdersPage() {
  useSplitDisplayName(() => t('orders.title'));
  const orders = useOrdersQuery();
  const sorted = () =>
    !orders.isPending && orders.data ? sortOrders(orders.data) : [];
  const buying = () => sorted().filter((order) => order.role === 'buyer');
  const selling = () => sorted().filter((order) => order.role === 'seller');
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        <div
          class="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 touch:pt-(--mobile-content-inset-top)"
          data-testid="orders-page"
        >
          <h1 class="font-semibold text-ink text-xl">{t('orders.title')}</h1>
          <Switch>
            <Match when={orders.isPending}>
              <div class="flex flex-col gap-2">
                <For each={[0, 1, 2]}>
                  {() => (
                    <div class="skeleton-shimmer h-16 rounded-xl bg-skeleton" />
                  )}
                </For>
              </div>
            </Match>
            <Match when={!orders.data}>
              <p class="text-ink-muted text-sm">{t('orders.loadFailed')}</p>
            </Match>
            <Match when={sorted().length === 0}>
              <EmptyStatePanel
                title={t('orders.empty')}
                description={t('orders.emptyBody')}
              />
            </Match>
            <Match when={sorted().length > 0}>
              <OrderSection title={t('orders.buying')} orders={buying()} />
              <OrderSection title={t('orders.selling')} orders={selling()} />
            </Match>
          </Switch>
        </div>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}
