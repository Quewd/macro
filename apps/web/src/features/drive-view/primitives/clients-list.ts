import type { DriveRootView } from '../core/types';

/**
 * The Clients list stands in for the Clients folder only until that folder
 * exists. Once it does (made here, in the sidebar or elsewhere), the list
 * opens the folder itself, so the client folders inside it show.
 */
export function clientsListRedirect(args: {
  rootView: DriveRootView;
  atOwnedRoot: boolean;
  clientsRootId: string | undefined;
}): string | undefined {
  return args.rootView === 'clients' && args.atOwnedRoot
    ? args.clientsRootId
    : undefined;
}

/**
 * Where a new folder goes. On the Clients list it is a client, so it goes
 * inside Clients (`make-clients-root` when that folder must be made first);
 * a folder made at the top level would never show on that list.
 */
export function newFolderPlace(args: {
  rootView: DriveRootView;
  atOwnedRoot: boolean;
  parentId: string | null;
  clientsRootId: string | undefined;
}): { parentId: string | null } | 'make-clients-root' {
  if (args.rootView !== 'clients' || !args.atOwnedRoot)
    return { parentId: args.parentId };
  return args.clientsRootId
    ? { parentId: args.clientsRootId }
    : 'make-clients-root';
}
