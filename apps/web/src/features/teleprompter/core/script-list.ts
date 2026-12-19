import { sameScript } from './script';
import type { TeleprompterDrafts } from './settings';

/** An order to film, as the server sends it: soonest due first. */
export interface OrderScript {
  orderId: string;
  title: string;
  clientName: string;
  /** The client's brief as they wrote it; empty when they wrote none. */
  brief: string;
  status: string;
  dueAt: string | null;
  createdAt: string;
}

/** What the server answers the teleprompter's owner. */
export interface OrderScripts {
  scripts: OrderScript[];
  /** Orders the client is reviewing: they come back when one wants changes. */
  delivered: string[];
  /** False for every other account (always an empty list); older servers refused them with a 404 instead. */
  owner?: boolean;
}

/** The owner's answer; nothing for an account that is not the owner. */
export function ownerAnswer(
  answer: OrderScripts | undefined
): OrderScripts | undefined {
  return answer?.owner === false ? undefined : answer;
}

/** One row of the script list. */
export type ScriptItem =
  | {
      kind: 'order';
      id: string;
      order: OrderScript;
      text: string;
      edited: boolean;
    }
  | { kind: 'own'; id: string; text: string };

/** The order's date to show: when it is due, else when it was ordered. */
export const orderDate = (order: OrderScript) => ({
  due: order.dueAt !== null,
  date: order.dueAt ?? order.createdAt,
});

/** The orders in the server's order, and the person's own, newest on top. */
export function listScripts(
  orders: OrderScript[],
  drafts: TeleprompterDrafts
): { own: ScriptItem[]; orders: ScriptItem[] } {
  return {
    own: drafts.own.map((script) => ({ kind: 'own', ...script })),
    orders: orders.map((order) => {
      const edit = drafts.edits[order.orderId];
      return {
        kind: 'order',
        id: order.orderId,
        order,
        text: edit ?? order.brief,
        edited: edit !== undefined && edit !== order.brief,
      };
    }),
  };
}

/**
 * The drafts after `item`'s text became `text`. Text that says what the
 * client's brief says keeps no edit, so a later change by the client shows.
 */
export function withText(
  drafts: TeleprompterDrafts,
  item: ScriptItem,
  text: string
): TeleprompterDrafts {
  if (item.kind === 'own') {
    return {
      ...drafts,
      own: drafts.own.map((script) =>
        script.id === item.id ? { ...script, text } : script
      ),
    };
  }
  const { [item.id]: _, ...edits } = drafts.edits;
  return {
    ...drafts,
    edits: sameScript(text, item.order.brief)
      ? edits
      : { ...edits, [item.id]: text },
  };
}

/** The drafts without the edits of orders that are over: not in `orderIds`. */
export function withoutEnded(
  drafts: TeleprompterDrafts,
  orderIds: ReadonlySet<string>
): TeleprompterDrafts {
  const edits = Object.entries(drafts.edits);
  const kept = edits.filter(([orderId]) => orderIds.has(orderId));
  return kept.length === edits.length
    ? drafts
    : { ...drafts, edits: Object.fromEntries(kept) };
}
