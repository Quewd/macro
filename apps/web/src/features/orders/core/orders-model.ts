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
  | 'canceled';

export type OrderRole = 'buyer' | 'seller';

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
  authorRole: OrderRole;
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

/** Extra-word pricing of a package (cents). */
export interface WordPricingCents {
  includedWords: number;
  wordsPerIncrement: number;
  pricePerIncrementCents: number;
}

/**
 * The price the server will charge, shown before paying: the base price plus
 * one step per started block of extra words. Mirrors `price_cents` in the
 * auth service's `domain/marketplace_orders.rs`; the server's price is the one
 * charged.
 */
export function priceCents(
  basePriceCents: number,
  words: number,
  pricing: WordPricingCents | null | undefined
): number {
  if (!pricing || pricing.wordsPerIncrement <= 0) return basePriceCents;
  const extra = Math.max(0, Math.floor(words) - pricing.includedWords);
  if (extra === 0) return basePriceCents;
  const steps = Math.ceil(extra / pricing.wordsPerIncrement);
  return basePriceCents + steps * Math.max(0, pricing.pricePerIncrementCents);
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
  return status !== 'complete' && status !== 'canceled';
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
