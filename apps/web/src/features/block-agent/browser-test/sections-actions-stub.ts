import { createSignal } from 'solid-js';

/**
 * Stands in for the app's entity actions in the sections fixture: what they do
 * to a conversation (mark its notifications read, archive it) is recorded in
 * signals the fixture rows read, so the section menu's effect is visible.
 */
const [read, setRead] = createSignal<ReadonlySet<string>>(new Set());
const [archived, setArchived] = createSignal<ReadonlySet<string>>(new Set());
const [unread, setUnread] = createSignal<ReadonlySet<string>>(new Set());

export { archived, read, setUnread, unread };

type Row = { id: string };

export const makeMarkNotificationsReadAction = () => ({
  canExecute: (row: Row) => unread().has(row.id) && !read().has(row.id),
  execute: async (rows: Row[]) => {
    setRead(new Set([...read(), ...rows.map((row) => row.id)]));
  },
});

export const makeArchiveSessionAction = () => ({
  canExecute: () => true,
  isArchived: (row: Row) => archived().has(row.id),
  execute: async (rows: Row[]) => {
    setArchived(new Set([...archived(), ...rows.map((row) => row.id)]));
  },
});
