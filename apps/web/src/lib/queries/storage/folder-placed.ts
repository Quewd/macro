/** A folder that now sits in `parentId`: just created, uploaded, or moved there. */
export type PlacedFolder = {
  id: string;
  name: string;
  parentId: string | null;
  how: 'created' | 'uploaded' | 'moved';
};

const listeners = new Set<(folder: PlacedFolder) => void>();

/**
 * Hears every folder placed through `createProject`, a folder upload, or a
 * move into a folder, from any surface. Returns the unsubscribe.
 */
export function onFolderPlaced(listener: (folder: PlacedFolder) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyFolderPlaced(folder: PlacedFolder) {
  for (const listener of listeners) listener(folder);
}
