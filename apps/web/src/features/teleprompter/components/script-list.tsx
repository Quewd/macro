import { formatLocale, t } from '@app/lib/i18n';
import PlusIcon from '@icon/system/regular/plus.svg';
import { Button, cn } from '@ui';
import { For, type JSX, Show } from 'solid-js';
import { hasScript, scriptTitle } from '../core/script';
import {
  type OrderScript,
  orderDate,
  type ScriptItem,
} from '../core/script-list';

const formatDay = (iso: string) =>
  new Intl.DateTimeFormat(formatLocale(), {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(new Date(iso));

export function orderDay(order: OrderScript): string {
  const { due, date } = orderDate(order);
  return t(due ? 'teleprompter.due' : 'teleprompter.ordered', {
    date: formatDay(date),
  });
}

function ScriptRow(props: {
  name: string;
  detail?: string;
  badge?: string;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={props.onSelect}
      aria-current={props.active ? 'true' : undefined}
      class={cn(
        'flex w-full flex-col gap-0.5 rounded-lg px-3 py-2 text-left outline-none not-touch:hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent',
        props.active && 'bg-hover'
      )}
      data-testid="script-row"
    >
      <span class="flex w-full items-center gap-2">
        <span class="min-w-0 flex-1 truncate font-medium text-ink text-sm">
          {props.name}
        </span>
        <Show when={props.badge}>
          <span class="shrink-0 text-ink-muted text-xs">{props.badge}</span>
        </Show>
      </span>
      <Show when={props.detail}>
        <span class="w-full truncate text-ink-muted text-xs">
          {props.detail}
        </span>
      </Show>
    </button>
  );
}

function ListGroup(props: {
  title: string;
  action?: JSX.Element;
  children: JSX.Element;
}) {
  return (
    <section class="flex flex-col gap-1">
      <div class="flex h-8 items-center justify-between px-3">
        <h2 class="font-semibold text-ink-muted text-xs">{props.title}</h2>
        {props.action}
      </div>
      {props.children}
    </section>
  );
}

/** Scripts to film: the open orders, soonest due first, then typed ones. */
export function ScriptList(props: {
  orders: ScriptItem[];
  own: ScriptItem[];
  selectedId: string | undefined;
  onSelect: (item: ScriptItem) => void;
  onCreate: () => void;
}) {
  const badge = (item: ScriptItem) => {
    if (!hasScript(item.text)) return t('teleprompter.noScript');
    return item.kind === 'order' && item.edited
      ? t('teleprompter.edited')
      : undefined;
  };
  return (
    <nav class="flex flex-col gap-4" aria-label={t('teleprompter.scripts')}>
      <ListGroup title={t('teleprompter.toFilm')}>
        <Show
          when={props.orders.length > 0}
          fallback={
            <p class="px-3 text-ink-muted text-sm">
              {t('teleprompter.noOrders')}
            </p>
          }
        >
          <For each={props.orders}>
            {(item) =>
              item.kind === 'order' && (
                <ScriptRow
                  name={item.order.clientName}
                  detail={`${orderDay(item.order)} · ${item.order.title}`}
                  badge={badge(item)}
                  active={item.id === props.selectedId}
                  onSelect={() => props.onSelect(item)}
                />
              )
            }
          </For>
        </Show>
      </ListGroup>
      <ListGroup
        title={t('teleprompter.mine')}
        action={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('teleprompter.newScript')}
            tooltip={t('teleprompter.newScript')}
            onClick={props.onCreate}
          >
            <PlusIcon class="size-4" />
          </Button>
        }
      >
        <For each={props.own}>
          {(item) => (
            <ScriptRow
              name={scriptTitle(item.text) ?? t('teleprompter.untitled')}
              active={item.id === props.selectedId}
              onSelect={() => props.onSelect(item)}
            />
          )}
        </For>
      </ListGroup>
    </nav>
  );
}
