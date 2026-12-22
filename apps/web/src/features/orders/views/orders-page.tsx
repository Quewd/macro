import { ViewShell } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import { MobileWebMenuButton } from '@components/app/mobile/mobile-web-menu-parts';
import { PullToRefresh } from '@components/app/mobile/PullToRefresh';
import { refetchQueries } from '@components/app/mobile/pull-refresh-start';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useSplitDisplayName } from '@components/app/split-layout/layoutUtils';
import { SplitPanel } from '@components/app/split-panel';
import { isMobileWeb } from '@core/mobile/isMobileWeb';
import { queryClient } from '@queries/client';
import { EmptyStatePanel } from '@ui/components/EmptyStatePanel';
import {
  createSignal,
  For,
  type JSX,
  Match,
  onCleanup,
  Show,
  Switch,
} from 'solid-js';
import {
  counterparty,
  formatDate,
  OrderStatusBadge,
  orderPrice,
} from '../components/order-parts';
import { type OrderView, sortOrders } from '../core/orders-model';
import { orderContent } from '../order-navigation';
import { orderKeys } from '../queries/keys';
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
  // Pulled from the top of the list, or from the empty page, the orders read
  // again; what is listed stays meanwhile.
  const [column, setColumn] = createSignal<HTMLDivElement>();
  const [empty, setEmpty] = createSignal<HTMLDivElement>();
  // The page bar holds the title on every device, as on the other pages; the
  // list and the empty state share one column below it.
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        <ViewShell.Root aside={false}>
          <ViewShell.Main class="relative" data-testid="orders-page">
            {/* The phone website leads with its menu, where every other page
                has it; elsewhere the bar keeps its own navigation. */}
            <ViewShell.TopBar
              touch
              navigation={isMobileWeb() ? <MobileWebMenuButton /> : undefined}
            >
              <ViewShell.TopBarTitle>
                <h1 class="truncate text-sm font-semibold tracking-[-0.02em] text-ink touch:px-3 touch:text-base">
                  {t('orders.title')}
                </h1>
              </ViewShell.TopBarTitle>
            </ViewShell.TopBar>
            <PullToRefresh
              scrollContainer={() => column() ?? empty()}
              onRefresh={() =>
                refetchQueries(queryClient, [orderKeys.list.queryKey])
              }
            />
            <Switch>
              <Match when={orders.isPending}>
                <OrdersColumn ref={setColumn}>
                  <For each={[0, 1, 2]}>
                    {() => (
                      <div class="skeleton-shimmer h-16 rounded-xl bg-skeleton" />
                    )}
                  </For>
                </OrdersColumn>
              </Match>
              <Match when={!orders.data}>
                <OrdersColumn ref={setColumn}>
                  <p class="text-ink-muted text-sm">{t('orders.loadFailed')}</p>
                </OrdersColumn>
              </Match>
              <Match when={sorted().length === 0}>
                <div ref={setEmpty} class="flex min-h-0 flex-1 flex-col">
                  <EmptyStatePanel
                    centered
                    title={t('orders.empty')}
                    description={t('orders.emptyBody')}
                  />
                </div>
              </Match>
              <Match when={sorted().length > 0}>
                <OrdersColumn ref={setColumn}>
                  <OrderSection title={t('orders.buying')} orders={buying()} />
                  <OrderSection
                    title={t('orders.selling')}
                    orders={selling()}
                  />
                </OrdersColumn>
              </Match>
            </Switch>
          </ViewShell.Main>
        </ViewShell.Root>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}

/** The one scrolling column the list, its loading rows and errors sit in. */
function OrdersColumn(props: {
  children: JSX.Element;
  ref: (el: HTMLDivElement | undefined) => void;
}) {
  const ref = props.ref;
  onCleanup(() => ref(undefined));
  return (
    <div ref={ref} class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-2 pb-6 touch:pt-(--mobile-content-inset-top)">
        {props.children}
      </div>
    </div>
  );
}
