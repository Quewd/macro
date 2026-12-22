/**
 * The order page as legacy drew it: a header card (counterparty, status,
 * the expected date and a countdown) over one "Order activity" feed where
 * lifecycle steps, deliveries, revision requests and messages share a rail
 * in time order. Pure: the page renders what these return.
 */
import { match } from 'ts-pattern';
import type {
  OrderDelivery,
  OrderDetail,
  OrderExtension,
  OrderMessage,
  OrderRevision,
} from './orders-model';

export type TimelineKind =
  | 'created'
  | 'paid'
  | 'reminder'
  | 'brief'
  | 'skipped'
  | 'delivered'
  | 'revision'
  | 'message'
  | 'notice'
  | 'extensionRequested'
  | 'extensionEnded'
  | 'completed'
  | 'canceled';

export type TimelineEntry =
  | {
      kind: Exclude<
        TimelineKind,
        | 'delivered'
        | 'revision'
        | 'message'
        | 'notice'
        | 'extensionRequested'
        | 'extensionEnded'
      >;
      id: string;
      at: string | null;
    }
  | {
      kind: 'delivered';
      id: string;
      at: string;
      delivery: OrderDelivery;
      version: number;
      latest: boolean;
    }
  | {
      kind: 'revision';
      id: string;
      at: string;
      revision: OrderRevision;
      number: number;
    }
  | {
      kind: 'message' | 'notice';
      id: string;
      at: string;
      message: OrderMessage;
    }
  | {
      kind: 'extensionRequested' | 'extensionEnded';
      id: string;
      at: string;
      extension: OrderExtension;
    };

const time = (iso: string | null) => {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? ms : null;
};

/**
 * Every step of the order, oldest first. A step without its own time (an
 * order completed or canceled) closes the feed. Ties keep the lifecycle
 * order: the cause before its effect.
 */
export function orderTimeline(order: OrderDetail): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    { kind: 'created', id: 'created', at: order.createdAt },
  ];
  if (order.paidAt)
    entries.push({ kind: 'paid', id: 'paid', at: order.paidAt });
  if (order.requirementsRemindedAt)
    entries.push({
      kind: 'reminder',
      id: 'reminder',
      at: order.requirementsRemindedAt,
    });
  if (order.requirementsSkippedAt)
    entries.push({
      kind: 'skipped',
      id: 'skipped',
      at: order.requirementsSkippedAt,
    });
  else if (order.requirementsSubmittedAt)
    entries.push({
      kind: 'brief',
      id: 'brief',
      at: order.requirementsSubmittedAt,
    });
  const deliveries = [...order.deliveries].sort(
    (a, b) => a.sequence - b.sequence
  );
  deliveries.forEach((delivery, index) =>
    entries.push({
      kind: 'delivered',
      id: `delivery-${delivery.id}`,
      at: delivery.createdAt,
      delivery,
      version: index + 1,
      latest: index === deliveries.length - 1,
    })
  );
  order.revisions.forEach((revision, index) =>
    entries.push({
      kind: 'revision',
      id: `revision-${revision.id}`,
      at: revision.createdAt,
      revision,
      number: index + 1,
    })
  );
  for (const extension of order.extensions ?? []) {
    entries.push({
      kind: 'extensionRequested',
      id: `extension-${extension.id}`,
      at: extension.requestedAt,
      extension,
    });
    if (extension.outcome && extension.decidedAt)
      entries.push({
        kind: 'extensionEnded',
        id: `extension-ended-${extension.id}`,
        at: extension.decidedAt,
        extension,
      });
  }
  for (const message of order.messages)
    entries.push({
      kind: message.authorRole === 'system' ? 'notice' : 'message',
      id: `message-${message.id}`,
      at: message.createdAt,
      message,
    });
  const ordered = entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      const at = time(a.entry.at) ?? 0;
      const bt = time(b.entry.at) ?? 0;
      return at - bt || a.index - b.index;
    })
    .map(({ entry }) => entry);
  if (order.status === 'complete')
    ordered.push({
      kind: 'completed',
      id: 'completed',
      at: order.autoCompletedAt ?? null,
    });
  if (order.status === 'canceled' || order.status === 'refunded')
    ordered.push({ kind: 'canceled', id: 'canceled', at: null });
  return ordered;
}

/**
 * Rail tone per entry (legacy timelineRailTones): during an open revision,
 * everything from the latest revision request on is orange.
 */
export function railTones(
  entries: readonly TimelineEntry[],
  inRevision: boolean
): Array<'default' | 'revision'> {
  let from = -1;
  if (inRevision)
    entries.forEach((entry, index) => {
      if (entry.kind === 'revision') from = index;
    });
  return entries.map((_, index) =>
    from >= 0 && index >= from ? 'revision' : 'default'
  );
}

export type HeaderDateLabel =
  | 'expected'
  | 'revisionDue'
  | 'wasDue'
  | 'waitingForBrief'
  | 'notStarted'
  | 'awaitingPayment'
  | 'delivered'
  | 'autoComplete'
  | 'completionPending'
  | 'complete'
  | 'autoCompleted'
  | 'canceled';

/**
 * The header card's date block (legacy OrderDetailStack): which label it
 * shows, the date under it, and whether the order is late (the status pill
 * then reads "Late").
 */
export function headerDate(
  order: Pick<
    OrderDetail,
    'status' | 'dueAt' | 'reviewDueAt' | 'autoCompletedAt'
  >,
  now: number
): { label: HeaderDateLabel; date: string | null; late: boolean } {
  const due = time(order.dueAt);
  const none = (label: HeaderDateLabel) => ({ label, date: null, late: false });
  return match(order.status)
    .with('awaiting_payment', () => none('awaitingPayment'))
    .with('awaiting_requirements', () => none('waitingForBrief'))
    .with('delivered', () => {
      const review = time(order.reviewDueAt ?? null);
      if (review === null) return none('delivered');
      // Legacy: "Automatic completion in", then "Completion pending" until
      // the server completes it.
      return now >= review
        ? none('completionPending')
        : {
            label: 'autoComplete' as const,
            date: order.reviewDueAt ?? null,
            late: false,
          };
    })
    .with('complete', () =>
      order.autoCompletedAt ? none('autoCompleted') : none('complete')
    )
    .with('canceled', 'refunded', () => none('canceled'))
    .with('in_revision', () =>
      due === null
        ? none('notStarted')
        : { label: 'revisionDue' as const, date: order.dueAt, late: false }
    )
    .with('in_progress', () => {
      if (due === null) return none('notStarted');
      const late = now >= due;
      return {
        label: late ? ('wasDue' as const) : ('expected' as const),
        date: order.dueAt,
        late,
      };
    })
    .exhaustive();
}

/** Days, hours, minutes and seconds left until `dueAt` (zeros once past). */
export function countdownParts(
  dueAt: string,
  now: number
): { days: number; hours: number; minutes: number; seconds: number } {
  const left = Math.max(0, Math.floor(((time(dueAt) ?? now) - now) / 1000));
  return {
    days: Math.floor(left / 86_400),
    hours: Math.floor((left % 86_400) / 3600),
    minutes: Math.floor((left % 3600) / 60),
    seconds: left % 60,
  };
}

/** Who took a step: one side of the order, or the site itself. */
export type TimelineActor = 'buyer' | 'seller' | 'system';

/**
 * Who took each step, as legacy's activity rows name them ("Alex placed the
 * order"). A canceled paid order was closed by the site (no brief in 14
 * days); only an unpaid order is canceled by its buyer.
 */
export function entryActor(
  entry: TimelineEntry,
  order: Pick<OrderDetail, 'paidAt' | 'autoCompletedAt'>
): TimelineActor {
  return (
    match(entry)
      .with(
        { kind: 'message' },
        { kind: 'notice' },
        ({ message }) => message.authorRole
      )
      .with(
        { kind: 'created' },
        { kind: 'paid' },
        { kind: 'brief' },
        { kind: 'revision' },
        (): TimelineActor => 'buyer'
      )
      // Completed at the end of the review window: the site did it.
      .with(
        { kind: 'completed' },
        (): TimelineActor => (order.autoCompletedAt ? 'system' : 'buyer')
      )
      .with(
        { kind: 'reminder' },
        { kind: 'skipped' },
        { kind: 'delivered' },
        { kind: 'extensionRequested' },
        (): TimelineActor => 'seller'
      )
      // No answer in 48 hours: the site accepted it.
      .with(
        { kind: 'extensionEnded' },
        ({ extension }): TimelineActor =>
          extension.outcome === 'auto_accepted' ? 'system' : 'buyer'
      )
      .with(
        { kind: 'canceled' },
        (): TimelineActor => (order.paidAt ? 'system' : 'buyer')
      )
      .exhaustive()
  );
}
