/**
 * Assets folder categories (pure; no network, no UI).
 *
 * Clients and Projects are categories, not folder types. Clients is the
 * owner's top-level folder named "Clients"; each folder directly inside it is a
 * client folder. Projects is every other top-level folder the owner has.
 */
import { SYSTEM_PROPERTY_IDS } from '@property/identifiers';
import type { PropertyApiValues } from '@property/types';
import type { DriveFolderNode } from './types';

export const CLIENTS_FOLDER_NAME = 'Clients';

export type CategoryFolder = {
  id: string;
  name: string;
  parentId?: string | null;
  userId?: string;
  createdAt?: string;
};

const isClientsName = (name: string) =>
  name.trim().toLowerCase() === CLIENTS_FOLDER_NAME.toLowerCase();

/**
 * The owner's top-level "Clients" folder, if it exists. With more than one,
 * the oldest wins, so the pick never changes between reads.
 */
export function findClientsRoot<F extends CategoryFolder>(
  folders: readonly F[],
  userId: string | undefined
): F | undefined {
  const candidates = folders.filter(
    (folder) =>
      !folder.parentId &&
      (!userId || folder.userId === undefined || folder.userId === userId) &&
      isClientsName(folder.name)
  );
  return candidates.sort(
    (a, b) =>
      (a.createdAt ?? '').localeCompare(b.createdAt ?? '') ||
      a.id.localeCompare(b.id)
  )[0];
}

/**
 * Splits the owner's folder tree into the two categories: `clients` are the
 * nodes directly inside Clients, `projects` every other root.
 */
export function splitAssetCategories(
  ownedTree: readonly DriveFolderNode[],
  clientsRootId: string | undefined
): { clients: DriveFolderNode[]; projects: DriveFolderNode[] } {
  const root = clientsRootId
    ? ownedTree.find((node) => node.id === clientsRootId)
    : undefined;
  return {
    clients: root ? [...root.children] : [],
    projects: ownedTree.filter((node) => node.id !== root?.id),
  };
}

/**
 * The owner's top-level folders other than Clients, by name: what the Assets
 * root lists under its categories, so a folder made there is seen there.
 */
export function rootProjectFolders<F extends CategoryFolder>(
  folders: readonly F[],
  userId: string | undefined,
  clientsRootId: string | undefined
): F[] {
  const known = new Set(folders.map((folder) => folder.id));
  return folders
    .filter(
      (folder) =>
        (!folder.parentId || !known.has(folder.parentId)) &&
        (!userId || folder.userId === undefined || folder.userId === userId) &&
        folder.id !== clientsRootId
    )
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, {
        numeric: true,
        sensitivity: 'base',
      })
    );
}

/**
 * The Clients folder's id. The remembered id wins while that folder still
 * exists at the top level, so renaming it keeps it Clients; otherwise the
 * owner's top-level folder named "Clients" (oldest first).
 */
export function resolveClientsRootId(
  folders: readonly CategoryFolder[],
  userId: string | undefined,
  rememberedId: string | undefined
): string | undefined {
  if (
    rememberedId &&
    folders.some((folder) => folder.id === rememberedId && !folder.parentId)
  )
    return rememberedId;
  return findClientsRoot(folders, userId)?.id;
}

/** Whether a folder named `name` at the top level becomes the Clients folder. */
export function isClientsRootName(name: string, parentId: string | null) {
  return !parentId && isClientsName(name);
}

/** The new client task's properties: its Source is the client folder. */
export function clientTaskProperties(
  folderId: string
): Array<[string, PropertyApiValues]> {
  return [
    [
      SYSTEM_PROPERTY_IDS.SOURCE,
      {
        valueType: 'ENTITY',
        refs: [{ entity_id: folderId, entity_type: 'PROJECT' }],
      },
    ],
  ];
}

/**
 * What the Assets root lists for its root view. Projects is every top-level
 * item but the Clients folder; Clients (before a Clients folder exists) is
 * empty. A search or filter shows its results whatever the view.
 */
export function rootViewItems<T extends { id: string }>(
  items: readonly T[],
  rootView: 'categories' | 'projects' | 'clients',
  clientsRootId: string | undefined,
  narrowed: boolean
): T[] {
  if (narrowed || rootView === 'categories') return [...items];
  if (rootView === 'clients') return [];
  return items.filter((item) => item.id !== clientsRootId);
}
