import { formatLocale, t } from '@app/lib/i18n';
import { Badge } from '@ui/components/Badge';
import { cn } from '@ui/utils/classname';
import { For } from 'solid-js';
import { match } from 'ts-pattern';
import {
  formatMoney,
  type OrderStage,
  type OrderStatus,
  type OrderView,
  revisionRounds,
  stageTrack,
} from '../core/orders-model';

const statusVariant = (status: OrderStatus) =>
  match(status)
    .with('complete', 'in_progress', () => 'success' as const)
    .with('delivered', 'in_revision', () => 'accent' as const)
    .with(
      'awaiting_payment',
      'awaiting_requirements',
      'canceled',
      'refunded',
      () => 'outline' as const
    )
    .exhaustive(() => 'outline' as const);

export const statusLabel = (status: OrderStatus) =>
  match(status)
    .with('awaiting_payment', () => t('orders.status_awaitingPayment'))
    .with('awaiting_requirements', () =>
      t('orders.status_awaitingRequirements')
    )
    .with('in_progress', () => t('orders.status_inProgress'))
    .with('delivered', () => t('orders.status_delivered'))
    .with('in_revision', () => t('orders.status_inRevision'))
    .with('complete', () => t('orders.status_complete'))
    .with('canceled', () => t('orders.status_canceled'))
    .with('refunded', () => t('orders.status_refunded'))
    .exhaustive(() => status);

export function OrderStatusBadge(props: { status: OrderStatus }) {
  return (
    <Badge variant={statusVariant(props.status)} data-testid="order-status">
      {statusLabel(props.status)}
    </Badge>
  );
}

export const formatDate = (iso: string) =>
  new Intl.DateTimeFormat(formatLocale(), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(iso));

export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat(formatLocale(), {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

/** "Buying from X" / "Selling for Y". */
export function counterparty(order: OrderView): string {
  return order.role === 'buyer'
    ? t('orders.from', { name: order.sellerName })
    : t('orders.for', { name: order.buyerName });
}

/** An amount in the reader's locale. */
export const money = (cents: number, currency: string) =>
  formatMoney(cents, currency, formatLocale());

export const orderPrice = (order: OrderView) =>
  money(order.amountCents, order.currency);

const stageLabel = (stage: OrderStage) =>
  match(stage)
    .with('requirements', () => t('orders.stage_requirements'))
    .with('in_progress', () => t('orders.stage_inProgress'))
    .with('delivered', () => t('orders.stage_delivered'))
    .with('revision', () => t('orders.stage_revision'))
    .with('complete', () => t('orders.stage_complete'))
    .exhaustive();

/**
 * The order's stages in one row (legacy Quew lanes): done ones filled,
 * the current one marked, the rest ahead. A revision round is orange.
 */
export function OrderStageTrack(props: { status: OrderStatus }) {
  return (
    <ol
      class="grid grid-cols-5 gap-1"
      aria-label={t('orders.stages')}
      data-testid="order-stages"
    >
      <For each={stageTrack(props.status)}>
        {(step) => (
          <li
            class="flex min-w-0 flex-col gap-1.5"
            aria-current={step.state === 'current' ? 'step' : undefined}
            data-state={step.state}
            data-stage={step.stage}
          >
            <span
              class={cn(
                'h-1 rounded-full',
                step.state === 'ahead' && 'bg-edge-muted',
                step.state !== 'ahead' &&
                  (step.stage === 'revision' ? 'bg-warning' : 'bg-accent')
              )}
            />
            <span
              class={cn(
                'truncate text-xs',
                step.state === 'current'
                  ? 'font-semibold text-ink'
                  : 'text-ink-muted'
              )}
            >
              {stageLabel(step.stage)}
            </span>
          </li>
        )}
      </For>
    </ol>
  );
}

/** "Revision 1 of 2", or "No revisions left" at the cap. */
export function revisionRoundText(
  order: Pick<OrderView, 'revisionsUsed' | 'revisionsAllowed'>
): string {
  const rounds = revisionRounds(order);
  if (rounds.unlimited)
    return rounds.used === 0
      ? t('orders.revisionsUnlimited')
      : t('orders.revisionRoundUnlimited', { used: rounds.used });
  if (rounds.allowed === 0) return t('orders.revisionsNone');
  if (rounds.used === 0)
    return t('orders.revisionsIncluded', { count: rounds.allowed });
  return t('orders.revisionRound', {
    used: rounds.used,
    allowed: rounds.allowed,
  });
}

/** The other party's name: the buyer sees the seller, the seller the buyer. */
export const otherPartyName = (order: OrderView) =>
  order.role === 'buyer' ? order.sellerName : order.buyerName;

/** The other party's initial in a circle, for the header. */
export function OtherPartyAvatar(props: { name: string }) {
  return (
    <span
      class="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent/15 font-semibold text-accent text-base"
      aria-hidden="true"
    >
      {props.name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}
