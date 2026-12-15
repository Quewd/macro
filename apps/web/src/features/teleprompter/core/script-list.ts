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
 * The drafts after `item`'s text became `text`. Text equal to the client's
 * own brief keeps no edit, so a later change by the client shows.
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
    edits: text === item.order.brief ? edits : { ...edits, [item.id]: text },
  };
}
