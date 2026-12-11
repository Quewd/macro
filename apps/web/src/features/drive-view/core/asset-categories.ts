/**
 * Assets folder categories (pure; no network, no UI).
 *
 * Clients and Projects are categories, not folder types. Clients is the
 * owner's top-level folder named "Clients"; each folder directly inside it is a
 * client folder. Projects is every other top-level folder the owner has.
 */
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
