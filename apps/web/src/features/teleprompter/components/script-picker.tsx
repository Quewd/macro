import { formatLocale, t } from '@app/lib/i18n';
import MinusIcon from '@icon/system/regular/minus.svg';
import PlusIcon from '@icon/system/regular/plus.svg';
import { cn } from '@ui/utils/classname';
import { For, Show } from 'solid-js';
import { hasScript, scriptTitle } from '../core/script';
import {
  type OrderScript,
  orderDate,
  type ScriptItem,
} from '../core/script-list';
import { ToolButton } from './controls';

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

export function scriptName(item: ScriptItem): string {
  return item.kind === 'order'
    ? item.order.clientName
    : (scriptTitle(item.text) ?? t('teleprompter.untitled'));
}

function detail(item: ScriptItem): string | undefined {
  const parts = [
    item.kind === 'order' ? orderDay(item.order) : undefined,
    item.kind === 'order' && item.edited ? t('teleprompter.edited') : undefined,
    hasScript(item.text) ? undefined : t('teleprompter.noScript'),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/**
 * The scripts list: the open orders, soonest due first, then typed ones, with
 * add and delete under it. Orders come and go by themselves.
 */
export function ScriptPicker(props: {
  orders: ScriptItem[];
  own: ScriptItem[];
  selected: ScriptItem | undefined;
  onSelect: (item: ScriptItem) => void;
  onCreate: () => void;
  onRemove: (item: ScriptItem) => void;
}) {
  return (
    <div class="flex flex-col gap-1.5">
      <span class="text-(--tp-muted) text-xs">{t('teleprompter.scripts')}</span>
      <div class="flex max-h-44 flex-col overflow-y-auto rounded-md border border-(--tp-line) bg-(--tp-field)">
        <For
          each={[...props.orders, ...props.own]}
          fallback={
            <p class="px-2 py-2 text-(--tp-muted) text-xs">
              {t('teleprompter.noOrders')}
            </p>
          }
        >
          {(item) => (
            <button
              type="button"
              onClick={() => props.onSelect(item)}
              aria-current={item.id === props.selected?.id ? 'true' : undefined}
              class={cn(
                'flex min-h-8 shrink-0 items-center justify-between gap-2 px-2 py-1 text-left text-(--tp-ink) text-[13px] outline-none focus-visible:bg-(--tp-raised)',
                item.id === props.selected?.id &&
                  'bg-(--tp-blue) focus-visible:bg-(--tp-blue)'
              )}
              data-testid="script-row"
            >
              <span class="min-w-0 truncate">{scriptName(item)}</span>
              <Show when={detail(item)}>
                <span class="shrink-0 text-[11px] opacity-70">
                  {detail(item)}
                </span>
              </Show>
            </button>
          )}
        </For>
      </div>
      <div class="flex justify-end">
        <ToolButton
          label={t('teleprompter.newScript')}
          onClick={props.onCreate}
          class="size-8"
        >
          <PlusIcon class="size-4" />
        </ToolButton>
        <ToolButton
          label={t('teleprompter.delete')}
          disabled={props.selected?.kind !== 'own'}
          onClick={() => props.selected && props.onRemove(props.selected)}
          class="size-8"
        >
          <MinusIcon class="size-4" />
        </ToolButton>
      </div>
    </div>
  );
}
