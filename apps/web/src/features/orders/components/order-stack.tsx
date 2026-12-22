import { t } from '@app/lib/i18n';
import { cn } from '@ui/utils/classname';
import {
  createSignal,
  For,
  type JSX,
  Match,
  onCleanup,
  type ParentProps,
  Show,
  Switch,
} from 'solid-js';
import { match } from 'ts-pattern';
import {
  countdownParts,
  entryActor,
  headerDate,
  orderTimeline,
  railTones,
  type TimelineEntry,
} from '../core/order-timeline';
import type { OrderDetail, OrderView } from '../core/orders-model';
import {
  formatDateTime,
  OrderStageTrack,
  OtherPartyAvatar,
  orderPrice,
  otherPartyName,
  revisionRoundText,
  statusLabel,
} from './order-parts';

/**
 * One lifted card in the order stack, as legacy's (Shop delivery-detail
 * cards, measured 2026-10-22): radius 28, padding 20, a hairline border and
 * a soft lift, 8px between cards; card titles 20/600/22.
 */
export function OrderCard(
  props: ParentProps<{ title?: string; label?: string; testId?: string }>
) {
  return (
    <section
      class="flex flex-col gap-3 rounded-[28px] border border-edge-muted bg-panel p-5 shadow-control"
      aria-label={props.label ?? props.title}
      data-testid={props.testId}
    >
      <Show when={props.title}>
        <h2 class="font-semibold text-ink text-xl leading-[22px]">
          {props.title}
        </h2>
      </Show>
      {props.children}
    </section>
  );
}

const clock = () => {
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => clearInterval(timer));
  return now;
};

const bigDate = (iso: string) =>
  new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
    .format(new Date(iso))
    .toUpperCase();

/** "Dec 23, 9:02 PM", in the viewer's timezone. */
export const shortDate = (iso: string) =>
  new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

const clockTime = (iso: string) =>
  new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

function Countdown(props: { dueAt: string; now: number }) {
  const parts = () => countdownParts(props.dueAt, props.now);
  return (
    <span
      class="flex items-baseline gap-2 font-bold text-[28px] text-ink tabular-nums leading-tight tracking-[-0.6px]"
      data-testid="order-countdown"
    >
      <Show when={parts().days > 0}>
        <span>{t('orders.countdown_days', { count: parts().days })}</span>
      </Show>
      <span>{t('orders.countdown_hours', { count: parts().hours })}</span>
      <span>{t('orders.countdown_minutes', { count: parts().minutes })}</span>
      <Show when={parts().days === 0}>
        <span>{t('orders.countdown_seconds', { count: parts().seconds })}</span>
      </Show>
    </span>
  );
}

/**
 * Legacy OrderDetailStack header card: the other party over the status pill
 * ("Late" once the due time passes), the menu top right, the expected date
 * with the stage track under it, then the countdown with the step the
 * caller takes next.
 */
export function OrderHeaderCard(props: {
  order: OrderView;
  menu?: JSX.Element;
  actions?: JSX.Element;
}) {
  const now = clock();
  const date = () => headerDate(props.order, now());
  // The delivery clock while work is owed; the completion clock (legacy
  // "Automatic completion in") while a delivery is under review.
  const running = () =>
    ((props.order.status === 'in_progress' ||
      props.order.status === 'in_revision') &&
      props.order.dueAt) ||
    (date().label === 'autoComplete' && date().date);
  return (
    <section
      class="relative flex flex-col rounded-[28px] border border-edge-muted bg-panel shadow-control"
      aria-label={t('orders.orderStatus')}
      data-testid="order-header-card"
    >
      <div class="flex flex-col items-center gap-2 px-5 pt-5 text-center">
        <OtherPartyAvatar name={otherPartyName(props.order)} />
        <span
          class="max-w-full truncate font-semibold text-base text-ink"
          data-testid="order-other-party"
        >
          {otherPartyName(props.order)}
        </span>
        <span
          class={cn(
            'rounded-full border px-2.5 py-0.5 font-medium text-xs',
            date().late
              ? 'border-transparent bg-failure-bg text-failure'
              : 'border-edge-muted bg-panel text-ink-muted'
          )}
          data-testid="order-status"
          data-late={date().late || undefined}
        >
          {date().late ? t('orders.late') : statusLabel(props.order.status)}
        </span>
      </div>
      <Show when={props.menu}>
        <div class="absolute top-4 right-4">{props.menu}</div>
      </Show>
      <div
        class="flex flex-col gap-1 px-5 pt-5"
        aria-label={t(`orders.date_${date().label}`)}
      >
        <p class="text-[13px] text-ink-muted" data-testid="order-date-label">
          {t(`orders.date_${date().label}`)}
        </p>
        <Show when={date().date}>
          {(iso) => (
            <time
              class="flex flex-wrap items-baseline gap-x-2.5 font-bold text-[28px] text-ink leading-tight tracking-[-0.6px]"
              dateTime={iso()}
              data-testid="order-due"
            >
              {bigDate(iso())} <span>{clockTime(iso())}</span>
            </time>
          )}
        </Show>
        <div class="pt-4 pb-2">
          <OrderStageTrack status={props.order.status} />
        </div>
      </div>
      <div
        class="flex flex-wrap items-center justify-between gap-4 p-5 empty:hidden"
        aria-label={t('orders.countdown')}
        data-testid="order-timer-card"
      >
        <Show when={running()}>
          {(due) => <Countdown dueAt={due()} now={now()} />}
        </Show>
        <div class="ml-auto flex flex-wrap items-center gap-2">
          {props.actions}
        </div>
      </div>
    </section>
  );
}

/** Legacy OrderDetailsBox: the package terms, folded in the activity card. */
function OrderDetailsBox(props: { order: OrderView }) {
  const facts = () =>
    [
      [t('orders.detail_price'), orderPrice(props.order)],
      [t('orders.detail_package'), props.order.packageTitle],
      props.order.words
        ? [
            t('orders.detail_words'),
            t('orders.words', { count: props.order.words }),
          ]
        : null,
      [
        t('orders.detail_delivery'),
        t('orders.deliveryDays', { count: props.order.deliveryDays }),
      ],
      [t('orders.detail_revisions'), revisionRoundText(props.order)],
    ].filter((fact): fact is string[] => Boolean(fact));
  return (
    <details
      class="rounded-2xl border border-edge-muted"
      data-testid="order-details-box"
    >
      <summary class="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 font-medium text-ink text-sm">
        <span class="truncate">{t('orders.details')}</span>
        <span class="text-ink-muted tabular-nums" data-testid="order-price">
          {orderPrice(props.order)}
        </span>
      </summary>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 px-4 pb-4 text-sm">
        <For each={facts()}>
          {([label, value]) => (
            <>
              <dt class="text-ink-muted">{label}</dt>
              <dd class="text-right text-ink">{value}</dd>
            </>
          )}
        </For>
      </dl>
    </details>
  );
}

/** The step's actor as the viewer reads it: "You", a name, or "Quewd". */
function actorName(entry: TimelineEntry, order: OrderDetail): string {
  const actor = entryActor(entry, order);
  if (actor === order.role) return t('orders.you');
  if (entry.kind === 'message') return entry.message.authorName;
  return match(actor)
    .with('buyer', () => order.buyerName)
    .with('seller', () => order.sellerName)
    .with('system', () => t('orders.systemActor'))
    .exhaustive();
}

/** What the actor did, after their name; empty for a message or notice. */
function entryAction(entry: TimelineEntry, order: OrderDetail): string {
  return match(entry)
    .with({ kind: 'revision' }, (revision) =>
      order.revisionsAllowed > 0
        ? t('orders.event_revision', {
            number: revision.number,
            allowed: order.revisionsAllowed,
          })
        : t('orders.event_revisionPlain')
    )
    .with({ kind: 'delivered' }, (delivered) =>
      t('orders.event_deliveredVersion', { number: delivered.version })
    )
    .with({ kind: 'message' }, { kind: 'notice' }, () => '')
    .with({ kind: 'created' }, () => t('orders.event_created'))
    .with({ kind: 'paid' }, () => t('orders.event_paid'))
    .with({ kind: 'reminder' }, () => t('orders.event_reminder'))
    .with({ kind: 'brief' }, () => t('orders.event_brief'))
    .with({ kind: 'skipped' }, () => t('orders.event_skipped'))
    .with({ kind: 'completed' }, () =>
      order.autoCompletedAt
        ? t('orders.event_autoCompleted')
        : t('orders.event_completed')
    )
    .with({ kind: 'canceled' }, () => t('orders.event_canceled'))
    .with({ kind: 'extensionRequested' }, ({ extension }) =>
      t('orders.event_extensionRequested', {
        date: shortDate(extension.proposedDueAt),
      })
    )
    .with({ kind: 'extensionEnded' }, ({ extension }) =>
      match(extension.outcome)
        .with('declined', () => t('orders.event_extensionDeclined'))
        .with('auto_accepted', () => t('orders.event_extensionAutoAccepted'))
        .with('accepted', null, () => t('orders.event_extensionAccepted'))
        .exhaustive()
    )
    .exhaustive();
}

/**
 * Legacy "Order activity": the package terms, then one rail where every
 * step, delivery, revision request and message sits in time order. An open
 * revision turns the rail orange from its request on.
 */
export function OrderActivityCard(props: {
  order: OrderDetail;
  renderDelivery?: (
    entry: Extract<TimelineEntry, { kind: 'delivered' }>
  ) => JSX.Element;
  composer?: JSX.Element;
}) {
  const entries = () => orderTimeline(props.order);
  const tones = () =>
    railTones(entries(), props.order.status === 'in_revision');
  return (
    <OrderCard title={t('orders.activity')} testId="order-activity">
      <OrderDetailsBox order={props.order} />
      <ol class="m-0 flex list-none flex-col p-0">
        <For each={entries()}>
          {(entry, index) => {
            const revision = () => tones()[index()] === 'revision';
            const minor = entry.kind === 'message' || entry.kind === 'notice';
            return (
              <li
                class="relative grid grid-cols-[32px_minmax(0,1fr)] gap-3 py-3"
                data-testid="order-event"
                data-kind={entry.kind}
                data-tone={tones()[index()]}
              >
                <Show when={index() < entries().length - 1}>
                  <span
                    aria-hidden="true"
                    class={cn(
                      'absolute top-11 -bottom-3 left-[15px] w-0.5',
                      revision() ? 'bg-warning' : 'bg-accent/30'
                    )}
                  />
                </Show>
                <span
                  aria-hidden="true"
                  class={cn(
                    'relative z-1 flex size-8 items-center justify-center rounded-full bg-panel',
                    revision() ? 'text-warning' : 'text-accent',
                    !minor &&
                      'shadow-[inset_0_0_0_1.5px_currentColor,0_0_0_4px_color-mix(in_srgb,currentColor_12%,transparent)]'
                  )}
                >
                  <span
                    class={cn(
                      'rounded-full bg-current',
                      minor ? 'size-2' : 'size-2.5'
                    )}
                  />
                </span>
                <div class="flex min-w-0 flex-col gap-1">
                  <div class="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span
                      class={cn(
                        'min-w-0 text-ink text-sm',
                        entry.kind === 'notice'
                          ? 'whitespace-pre-wrap text-ink-muted'
                          : 'font-semibold',
                        entry.kind === 'revision' && 'text-warning'
                      )}
                    >
                      <Show
                        when={entry.kind !== 'notice'}
                        fallback={entry.kind === 'notice' && entry.message.body}
                      >
                        <span
                          class="font-semibold"
                          data-testid="order-event-actor"
                        >
                          {actorName(entry, props.order)}
                        </span>
                        <Show when={entryAction(entry, props.order)}>
                          {(action) => (
                            <span class="font-normal text-ink-muted">
                              {' '}
                              {action()}
                            </span>
                          )}
                        </Show>
                      </Show>
                    </span>
                    <Show when={entry.at}>
                      {(at) => (
                        <time
                          class="shrink-0 text-ink-muted text-xs"
                          dateTime={at()}
                        >
                          {formatDateTime(at())}
                        </time>
                      )}
                    </Show>
                  </div>
                  <Switch>
                    <Match when={entry.kind === 'message' && entry}>
                      {(message) => (
                        <p
                          class="whitespace-pre-wrap text-ink text-sm"
                          data-testid="order-message"
                        >
                          {message().message.body}
                        </p>
                      )}
                    </Match>
                    <Match when={entry.kind === 'revision' && entry}>
                      {(revision) => (
                        <p
                          class="whitespace-pre-wrap text-ink text-sm"
                          data-testid="order-revision-note"
                        >
                          {revision().revision.note}
                        </p>
                      )}
                    </Match>

                    <Match
                      when={
                        entry.kind === 'delivered' &&
                        props.renderDelivery &&
                        entry
                      }
                    >
                      {(delivered) => props.renderDelivery?.(delivered())}
                    </Match>
                  </Switch>
                </div>
              </li>
            );
          }}
        </For>
      </ol>
      {props.composer}
    </OrderCard>
  );
}
