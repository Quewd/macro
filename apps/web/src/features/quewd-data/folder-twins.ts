/**
 * Pairs V2 folders with the imported quewd.com folders of the same path (no
 * network, no UI). The move made an empty V2 "Clients", "Archive" and so on
 * beside the imported ones that hold the files; the pair is one folder to the
 * person, so both open the same page.
 */
import { compareNames, type QuewdFolderNode } from './model';

export type NativeFolder = {
  id: string;
  name: string;
  parentId?: string | null;
};

const segment = (name: string) => name.trim().toLowerCase();

export type FolderTwins = {
  /** The imported folder at a V2 folder's path. */
  importedFor: (nativeId: string) => QuewdFolderNode | undefined;
  /** The V2 folder at an imported folder's path. */
  nativeFor: (importedId: string) => string | undefined;
  /** An imported folder by id. */
  node: (importedId: string) => QuewdFolderNode | undefined;
  /** An imported folder and the folders above it, top first. */
  trail: (importedId: string) => QuewdFolderNode[];
};

/**
 * `clientsRootId` is the V2 Clients folder, which stays Clients when renamed.
 * When several folders share a path, the first listed is the one paired.
 */
export function pairFolders(
  native: readonly NativeFolder[],
  imported: readonly QuewdFolderNode[],
  clientsRootId: string | undefined
): FolderTwins {
  const nodes = new Map<string, QuewdFolderNode>();
  const parents = new Map<string, QuewdFolderNode>();
  const importedPaths = new Map<string, string>();
  const importedByPath = new Map<string, QuewdFolderNode>();
  const stack = imported.map((node) => ({ node, path: segment(node.name) }));
  while (stack.length > 0) {
    const entry = stack.pop();
    if (!entry || nodes.has(entry.node.id)) continue;
    const { node, path } = entry;
    nodes.set(node.id, node);
    importedPaths.set(node.id, path);
    if (!importedByPath.has(path)) importedByPath.set(path, node);
    for (const child of node.children) {
      parents.set(child.id, node);
      stack.push({ node: child, path: `${path}/${segment(child.name)}` });
    }
  }

  const byId = new Map(native.map((folder) => [folder.id, folder]));
  const nativePath = (id: string): string | undefined => {
    const names: string[] = [];
    const seen = new Set<string>();
    let current = byId.get(id);
    while (current) {
      if (seen.has(current.id)) return undefined;
      seen.add(current.id);
      names.unshift(
        current.id === clientsRootId ? 'clients' : segment(current.name)
      );
      if (!current.parentId) return names.join('/');
      current = byId.get(current.parentId);
    }
    return undefined;
  };
  const nativeByPath = new Map<string, string>();
  for (const folder of native) {
    const path = nativePath(folder.id);
    if (path && (!nativeByPath.has(path) || folder.id === clientsRootId))
      nativeByPath.set(path, folder.id);
  }

  return {
    importedFor: (id) => {
      const path = nativePath(id);
      return path ? importedByPath.get(path) : undefined;
    },
    nativeFor: (id) => {
      const path = importedPaths.get(id);
      return path ? nativeByPath.get(path) : undefined;
    },
    node: (id) => nodes.get(id),
    trail: (id) => {
      const chain: QuewdFolderNode[] = [];
      const seen = new Set<string>();
      let current = nodes.get(id);
      while (current && !seen.has(current.id)) {
        seen.add(current.id);
        chain.unshift(current);
        current = parents.get(current.id);
      }
      return chain;
    },
  };
}

/** A folder's children that are not already listed as V2 folders. */
export function importedOnly(
  children: readonly QuewdFolderNode[],
  twins: FolderTwins
): QuewdFolderNode[] {
  return children
    .filter((child) => !twins.nativeFor(child.id))
    .sort(compareNames);
}
