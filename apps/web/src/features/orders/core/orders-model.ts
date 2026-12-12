/**
 * Marketplace orders as the auth service returns them (`/user/orders`), and
 * the pure helpers the checkout and order pages share. Every function only
 * uses its inputs.
 */

export type OrderStatus =
  | 'awaiting_payment'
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
  | 'cancel';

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
  dueAt: string | null;
  paidAt: string | null;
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

export interface OrderDetail extends OrderView {
  messages: OrderMessage[];
  deliveries: OrderDelivery[];
  revisions: OrderRevision[];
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
