import type { QueryClient } from '@tanstack/solid-query';
import { type QuewdChange, quewdDrive } from './drive-api';
import type { QuewdItem } from './model';

/** A file or folder of the imported library, as an edit sees it. */
export type EditTarget = {
  quewdId: string;
  kind: 'file' | 'folder';
  name: string;
  /** A file's folder; none for a file in no folder. */
  folderId?: string;
  /** A folder's own path, "Clients/acme". */
  path?: string;
};

/** Where a move goes: a folder, or the top of the library (`null`). */
export type MoveTarget = { id: string; path: string } | null;

/** The changes for an edit, and the changes that put it back. */
export type EditPlan = { forward: QuewdChange[]; back: QuewdChange[] };

const clean = (name: string) => name.trim().replace(/\//g, '-');

export function renamePlan(target: EditTarget, name: string): EditPlan | null {
  const next = clean(name);
  if (!next || next === target.name) return null;
  return {
    forward: [{ quewdId: target.quewdId, name: next }],
    back: [{ quewdId: target.quewdId, name: target.name }],
  };
}

/**
 * Moves files by folder and folders by path. Nothing moves into itself or
 * below itself, and a file in no folder cannot be moved, since no change can
 * put it back where it was.
 */
export function movePlan(
  targets: readonly EditTarget[],
  to: MoveTarget
): EditPlan | null {
  const forward: QuewdChange[] = [];
  const back: QuewdChange[] = [];
  for (const target of targets) {
    if (target.kind === 'file') {
      if (!to || !target.folderId || target.folderId === to.id) continue;
      forward.push({ quewdId: target.quewdId, folderId: to.id });
      back.push({ quewdId: target.quewdId, folderId: target.folderId });
    } else {
      const from = target.path;
      if (!from) continue;
      if (
        to &&
        (to.id === target.quewdId || `${to.path}/`.startsWith(`${from}/`))
      )
        continue;
      const path = to ? `${to.path}/${target.name}` : target.name;
      if (path === from) continue;
      forward.push({ quewdId: target.quewdId, path });
      back.push({ quewdId: target.quewdId, path: from });
    }
  }
  return forward.length ? { forward, back } : null;
}

const ITEMS = ['quewd', 'items'];

/** The answer to an edit has no import date; the row keeps the dates it had. */
const KEPT_DATES = ['createdAt', 'importedAt'] as const;
function patched(row: QuewdItem, answer: QuewdItem | undefined): QuewdItem {
  if (!answer) return row;
  const kept = Object.fromEntries(
    KEPT_DATES.filter(
      (key) => answer.metadata[key] == null && row.metadata[key] != null
    ).map((key) => [key, row.metadata[key]])
  );
  return Object.keys(kept).length
    ? { ...answer, metadata: { ...answer.metadata, ...kept } }
    : answer;
}

/**
 * Sends changes, then puts the answer into every loaded list: rows in place,
 * and the lists that gained or lost a row read again.
 */
export async function applyChanges(
  client: QueryClient,
  changes: QuewdChange[]
): Promise<void> {
  const answer = await quewdDrive().edit(changes);
  const fresh = new Map(answer.items.map((item) => [item.quewdId, item]));
  for (const [key, rows] of client.getQueriesData<QuewdItem[]>({
    queryKey: ITEMS,
  })) {
    if (!Array.isArray(rows) || !rows.some((row) => fresh.has(row.quewdId)))
      continue;
    client.setQueryData(
      key,
      rows
        .map((row) => patched(row, fresh.get(row.quewdId)))
        // A hidden folder (New folder undone) leaves every list.
        .filter((row) => row.metadata.hidden !== true)
    );
  }
  // Trash of a folder hides what is in it; restore brings rows back that the
  // loaded lists no longer hold: read every list again.
  const bulk = changes.some(
    (change) =>
      change.trashed === false || (change.trashed && answer.descendants > 0)
  );
  const folderChanged =
    answer.descendants > 0 ||
    answer.items.some((item) => item.kind === 'folder');
  await Promise.all([
    bulk ? client.invalidateQueries({ queryKey: ITEMS }) : undefined,
    client.invalidateQueries({ queryKey: ['quewd', 'starred'] }),
    client.invalidateQueries({ queryKey: ['quewd', 'trash'] }),
    folderChanged
      ? client.invalidateQueries({ queryKey: [...ITEMS, 'folder'] })
      : undefined,
    // One folder's files: small lists, read again. The whole-library list
    // (three parts) was patched above and is not read again.
    client.invalidateQueries({
      queryKey: [...ITEMS, 'file'],
      predicate: (query) => query.queryKey.length > 3,
    }),
    client.invalidateQueries({ queryKey: ['quewd', 'search'] }),
  ]);
}

/** Makes a folder and lists it at once. */
export async function makeFolder(
  client: QueryClient,
  name: string,
  parentId?: string
): Promise<QuewdItem | null> {
  const next = clean(name);
  if (!next) return null;
  const folder = await quewdDrive().createFolder(next, parentId);
  client.setQueryData<QuewdItem[]>([...ITEMS, 'folder'], (rows) =>
    rows ? [...rows, folder] : rows
  );
  return folder;
}
