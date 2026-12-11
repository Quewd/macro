import type { PropertyApiValues } from '@property/types';
import type { PlacedFolder } from '@queries/storage/folder-placed';
import {
  type CategoryFolder,
  clientTaskProperties,
  isClientsRootName,
  resolveClientsRootId,
} from '../core/asset-categories';

export type ClientFolderTaskOutcome =
  | 'task'
  | 'exists'
  | 'none'
  | 'failed'
  | 'skipped';

export type ClientFolderTaskDeps = {
  /** Every folder the user can see, fresh; undefined when the read fails. */
  loadFolders: () => Promise<readonly CategoryFolder[] | undefined>;
  userId: () => string | undefined;
  rememberedRoot: (userId: string) => string | undefined;
  rememberRoot: (userId: string, folderId: string) => void;
  /** Whether the folder already has its task; undefined when unknown. */
  hasTask: (folderId: string) => Promise<boolean | undefined>;
  /** Resolves true only once the task exists. */
  createTask: (
    title: string,
    properties: Array<[string, PropertyApiValues]>
  ) => Promise<boolean>;
  /** Tells the user the folder has no task yet and offers `retry`. */
  onFailed: (
    folder: PlacedFolder,
    retry: () => Promise<ClientFolderTaskOutcome>
  ) => void;
};

/**
 * The Clients rule: a folder placed directly inside Clients (created,
 * uploaded or moved there) gets one task whose Source is that folder; any
 * other folder gets none. A folder later moved out of Clients keeps its task.
 * The app makes one rule, so its memory of handled folders is app-wide.
 */
export function createClientFolderTaskRule(deps: ClientFolderTaskDeps) {
  const handled = new Set<string>();
  const inFlight = new Set<string>();

  const fail = (folder: PlacedFolder): ClientFolderTaskOutcome => {
    deps.onFailed(folder, () => apply(folder));
    return 'failed';
  };

  const apply = async (
    folder: PlacedFolder
  ): Promise<ClientFolderTaskOutcome> => {
    if (handled.has(folder.id) || inFlight.has(folder.id)) return 'skipped';
    inFlight.add(folder.id);
    try {
      const userId = deps.userId();
      const remembered = userId ? deps.rememberedRoot(userId) : undefined;
      const folders = await deps.loadFolders();

      if (isClientsRootName(folder.name, folder.parentId)) {
        // A new top-level Clients becomes the Clients folder only when there
        // is none yet.
        const others = (folders ?? []).filter((f) => f.id !== folder.id);
        if (userId && !resolveClientsRootId(others, userId, remembered))
          deps.rememberRoot(userId, folder.id);
        return 'none';
      }
      if (!folder.parentId) return 'none';
      if (!folders) {
        // Can't tell: offer Retry only when the folder may be in Clients.
        if (remembered && folder.parentId !== remembered) return 'none';
        return fail(folder);
      }

      const rootId = resolveClientsRootId(folders, userId, remembered);
      if (userId && rootId && rootId !== remembered)
        deps.rememberRoot(userId, rootId);
      // Where the folder is now: a Retry after a move out makes no task.
      const current = folders.find((f) => f.id === folder.id);
      const parentId = current ? (current.parentId ?? null) : folder.parentId;
      if (!rootId || parentId !== rootId) return 'none';

      // One task per folder, even across reloads, tabs and devices.
      const exists = await deps.hasTask(folder.id);
      if (exists === undefined) return fail(folder);
      if (exists) {
        handled.add(folder.id);
        return 'exists';
      }
      const created = await deps.createTask(
        folder.name,
        clientTaskProperties(folder.id)
      );
      if (!created) return fail(folder);
      handled.add(folder.id);
      return 'task';
    } finally {
      inFlight.delete(folder.id);
    }
  };

  return apply;
}
