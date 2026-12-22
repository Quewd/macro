import { match } from 'ts-pattern';
/**
 * Marketplace orders as the auth service returns them (`/user/orders`), and
 * the pure helpers the checkout and order pages share. Every function only
 * uses its inputs.
 */

export type OrderStatus =
  | 'awaiting_payment'
  | 'awaiting_requirements'
  | 'in_progress'
  | 'delivered'
  | 'in_revision'
  | 'complete'
  | 'canceled'
  | 'refunded';

export type OrderRole = 'buyer' | 'seller';

/** Who wrote a thread message; `system`: a notice from the site itself. */
export type OrderAuthor = OrderRole | 'system';

export type OrderAction =
  | 'pay'
  | 'message'
  | 'deliver'
  | 'request_revision'
  | 'accept'
  | 'cancel'
  | 'submit_requirements'
  | 'link_task'
  | 'remind_requirements'
  | 'skip_requirements'
  | 'request_extension'
  | 'decide_extension';

export interface OrderView {
  id: string;
  storeSlug: string;
  listingSlug: string;
  title: string;
  packageKey: string;
  packageTitle: string;
  words: number | null;
  amountCents: number;
  currency: string;
  buyerName: string;
  sellerName: string;
  brief: string;
  status: OrderStatus;
  deliveryDays: number;
  revisionsAllowed: number;
  revisionsUsed: number;
  /** Set when the work starts; null while the order waits on requirements. */
  dueAt: string | null;
  paidAt: string | null;
  requirementsSubmittedAt: string | null;
  /** When the seller sent "Send reminder" (once per order). */
  requirementsRemindedAt?: string | null;
  /** When the seller started without the brief ("Skip brief"). */
  requirementsSkippedAt?: string | null;
  /** When the latest delivery came in (the review window starts then). */
  deliveredAt?: string | null;
  /** When the site completed it at the end of the review window. */
  autoCompletedAt?: string | null;
  /** When the delivery under review completes on its own (only while on). */
  reviewDueAt?: string | null;
  /** The pending request for more time: when the seller asked. */
  extensionRequestedAt?: string | null;
  /** The pending request for more time: the date asked for. */
  extensionDueAt?: string | null;
  /** The pending request for more time: why. */
  extensionReason?: string | null;
  /** The seller's task carrying the order (the buyer never gets it). */
  taskId: string | null;
  createdAt: string;
  role: OrderRole;
  actions: OrderAction[];
}

export interface OrderMessage {
  id: string;
  authorRole: OrderAuthor;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface DeliveryFile {
  /** `document`: a V2 document; `quewd_file`: an old-site file linked in Assets. */
  kind: 'document' | 'quewd_file';
  refId: string;
  name: string;
  linked: boolean;
}

export interface OrderDelivery {
  id: string;
  sequence: number;
  message: string;
  files: DeliveryFile[];
  createdAt: string;
}

export interface OrderRevision {
  id: string;
  note: string;
  createdAt: string;
}

/** A request for more time and how it ended (`outcome` null: pending). */
export interface OrderExtension {
  id: string;
  previousDueAt: string;
  proposedDueAt: string;
  reason: string;
  requestedAt: string;
  outcome: 'accepted' | 'declined' | 'auto_accepted' | null;
  decidedAt: string | null;
}

export interface OrderDetail extends OrderView {
  messages: OrderMessage[];
  deliveries: OrderDelivery[];
  revisions: OrderRevision[];
  extensions?: OrderExtension[];
}

/** The server's price of a package: the one price checkout shows. */
export interface OrderQuote {
  packageTitle: string;
  amountCents: number;
  currency: string;
  deliveryDays: number;
  revisions: number;
  /** Extra-word pricing, for the hint under the word count. */
  wordPricing: {
    includedWords: number;
    wordsPerIncrement: number;
    pricePerIncrementCents: number;
  } | null;
}

/** Words in a script, as a buyer would count them. */
export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

/** `$1,234.50` in `locale` (whole amounts without cents). */
export function formatMoney(
  cents: number,
  currency: string,
  locale: string
): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

/** Whether the order still waits on someone (shown first in the list). */
export function isOpen(status: OrderStatus): boolean {
  return (
    status !== 'complete' && status !== 'canceled' && status !== 'refunded'
  );
}

/** The list order: open orders first, then newest first. */
export function sortOrders<T extends Pick<OrderView, 'status' | 'createdAt'>>(
  orders: readonly T[]
): T[] {
  return [...orders].sort((a, b) => {
    const open = Number(isOpen(b.status)) - Number(isOpen(a.status));
    return open !== 0 ? open : b.createdAt.localeCompare(a.createdAt);
  });
}

/** The PayPal return the order page acts on (`?paypal=return|cancel`). */
export function paypalReturn(search: string): 'return' | 'cancel' | null {
  const value = new URLSearchParams(search).get('paypal');
  return value === 'return' || value === 'cancel' ? value : null;
}

/** Why an order request failed, as an `orders.error_*` message key. */
export type OrderErrorKey =
  | 'error_changed'
  | 'error_notFound'
  | 'error_invalid'
  | 'error_paypal'
  | 'actionFailed';

/**
 * The message for a failed order request, from the error the auth client
 * returns (`{ code, message }`, alone or first in a list): a conflict means
 * the order moved meanwhile, 400 a request the server refused, 502 PayPal.
 */
export function orderErrorKey(error: unknown): OrderErrorKey {
  const first = Array.isArray(error) ? error[0] : error;
  const code =
    typeof first === 'object' && first !== null && 'code' in first
      ? String(first.code)
      : '';
  const message =
    typeof first === 'object' && first !== null && 'message' in first
      ? String(first.message)
      : '';
  if (code === 'CONFLICT') return 'error_changed';
  if (code === 'NOT_FOUND') return 'error_notFound';
  if (/status: 400\b/u.test(message)) return 'error_invalid';
  if (/status: 50[234]\b/u.test(message)) return 'error_paypal';
  return 'actionFailed';
}

/** How often to reread an order PayPal has yet to confirm (ms), else off. */
export function confirmPollMs(
  status: OrderStatus | undefined,
  returnedFromPayPal: boolean
): number | false {
  return returnedFromPayPal && status === 'awaiting_payment' ? 3_000 : false;
}

/**
 * The order's stages, legacy Quew lanes (task_quew_workflow): the buyer's
 * requirements, the work, the delivery under review, a revision round, done.
 */
export const ORDER_STAGES = [
  'requirements',
  'in_progress',
  'delivered',
  'revision',
  'complete',
] as const;

export type OrderStage = (typeof ORDER_STAGES)[number];

/** Where an order stands on the stage track; null before payment or once closed without delivery. */
export function orderStage(status: OrderStatus): OrderStage | null {
  switch (status) {
    case 'awaiting_requirements':
      return 'requirements';
    case 'in_progress':
      return 'in_progress';
    case 'delivered':
      return 'delivered';
    case 'in_revision':
      return 'revision';
    case 'complete':
      return 'complete';
    case 'awaiting_payment':
    case 'canceled':
    case 'refunded':
      return null;
  }
}

/** Each stage as done, current or ahead, for the track. */
export function stageTrack(
  status: OrderStatus
): { stage: OrderStage; state: 'done' | 'current' | 'ahead' }[] {
  const current = orderStage(status);
  const at = current === null ? -1 : ORDER_STAGES.indexOf(current);
  return ORDER_STAGES.map((stage, index) => ({
    stage,
    state:
      current === 'complete' || index < at
        ? 'done'
        : index === at
          ? 'current'
          : 'ahead',
  }));
}

/** Revision rounds: how many used of the package's cap, and whether any are left. */
export function revisionRounds(
  order: Pick<OrderView, 'revisionsUsed' | 'revisionsAllowed'>
): {
  used: number;
  allowed: number;
  left: number;
  capped: boolean;
  unlimited: boolean;
} {
  // A package saved without a count grants unlimited revisions (-1).
  if (order.revisionsAllowed < 0) {
    const used = Math.max(0, order.revisionsUsed);
    return {
      used,
      allowed: Number.POSITIVE_INFINITY,
      left: Number.POSITIVE_INFINITY,
      capped: false,
      unlimited: true,
    };
  }
  const allowed = order.revisionsAllowed;
  const used = Math.min(Math.max(0, order.revisionsUsed), allowed);
  return {
    used,
    allowed,
    left: allowed - used,
    capped: used >= allowed,
    unlimited: false,
  };
}

/**
 * Deliveries as versions, newest first: delivery n is Version n, the newest
 * one is the version under review (or accepted).
 */
export function deliveryVersions<T extends { sequence: number }>(
  deliveries: readonly T[]
): (T & { version: number; latest: boolean })[] {
  const newest = Math.max(0, ...deliveries.map((d) => d.sequence));
  return [...deliveries]
    .sort((a, b) => b.sequence - a.sequence)
    .map((delivery) => ({
      ...delivery,
      version: delivery.sequence,
      latest: delivery.sequence === newest,
    }));
}

/**
 * The clock a task carrying an order shows: the order's due date while the
 * work is owed, nothing while it waits on requirements, and the card's own
 * stopped states once delivered or closed.
 */
export function orderTaskClock(order: Pick<OrderView, 'status' | 'dueAt'>): {
  /** The card's status kind, or undefined to keep the task's own. */
  status:
    | 'not_started'
    | 'in_progress'
    | 'in_review'
    | 'completed'
    | 'canceled';
  /** The clock's deadline (ms); null while the work has no clock. */
  deadline: number | null;
  /** True only while the order waits on its requirements (not unpaid). */
  awaitingRequirements: boolean;
} {
  const due = order.dueAt === null ? null : Date.parse(order.dueAt);
  const deadline = due !== null && Number.isFinite(due) ? due : null;
  const awaitingRequirements = order.status === 'awaiting_requirements';
  const clock = (status: ReturnType<typeof orderTaskClock>['status']) => ({
    status,
    deadline: status === 'not_started' ? null : deadline,
    awaitingRequirements,
  });
  return match(order.status)
    .with('awaiting_payment', 'awaiting_requirements', () =>
      clock('not_started')
    )
    .with('in_progress', 'in_revision', () => clock('in_progress'))
    .with('delivered', () => clock('in_review'))
    .with('complete', () => clock('completed'))
    .with('canceled', 'refunded', () => clock('canceled'))
    .exhaustive();
}

/** The order each task carries, by task id (seller's view of the list). */
export function ordersByTask<T extends Pick<OrderView, 'taskId'>>(
  orders: readonly T[]
): Map<string, T> {
  const byTask = new Map<string, T>();
  for (const order of orders) if (order.taskId) byTask.set(order.taskId, order);
  return byTask;
}

/**
 * The card's auto-complete caption (legacy quew-card-status.ts): the two
 * largest units with a leading minus, "-1d 4h", "-3h 12m", "-12m", "-45s",
 * then "0s" once the window has ended. Null when nothing completes on its own.
 */
export function autoCompleteCaption(
  order: Pick<OrderView, 'status' | 'reviewDueAt'>,
  now: number
): string | null {
  if (order.status !== 'delivered' || !order.reviewDueAt) return null;
  const due = Date.parse(order.reviewDueAt);
  if (!Number.isFinite(due)) return null;
  const left = Math.max(0, Math.floor((due - now) / 1000));
  if (left === 0) return '0s';
  const units: [number, string][] = [
    [Math.floor(left / 86_400), 'd'],
    [Math.floor((left % 86_400) / 3600), 'h'],
    [Math.floor((left % 3600) / 60), 'm'],
    [left % 60, 's'],
  ];
  const first = units.findIndex(([value]) => value > 0);
  const shown = units
    .slice(first, first + 2)
    .filter(([value], index) => index === 0 || value > 0);
  return `-${shown.map(([value, unit]) => `${value}${unit}`).join(' ')}`;
}

/**
 * The date a seller asks for: the picked day (YYYY-MM-DD, in the viewer's
 * timezone) at the current due time of day. Null unless it is later than
 * the current due date.
 */
export function extensionDueAt(
  dueAt: string | null,
  day: string
): string | null {
  if (!dueAt || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const due = new Date(dueAt);
  const [year, month, date] = day.split('-').map(Number);
  const proposed = new Date(due);
  proposed.setFullYear(year, month - 1, date);
  return proposed.getTime() > due.getTime() ? proposed.toISOString() : null;
}
