import { formatLocale, t } from '@app/lib/i18n';
import { Badge } from '@ui/components/Badge';
import { match } from 'ts-pattern';
import {
  formatMoney,
  type OrderStatus,
  type OrderView,
} from '../core/orders-model';

const statusVariant = (status: OrderStatus) =>
  match(status)
    .with('complete', 'in_progress', () => 'success' as const)
    .with('delivered', 'in_revision', () => 'accent' as const)
    .with('awaiting_payment', 'canceled', 'refunded', () => 'outline' as const)
    .exhaustive(() => 'outline' as const);

export const statusLabel = (status: OrderStatus) =>
  match(status)
    .with('awaiting_payment', () => t('orders.status_awaitingPayment'))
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
