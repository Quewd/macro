import {
  type FolderTwins,
  importedOnly,
  pairFolders,
} from '@app/features/quewd-data/folder-twins';
import {
  buildFolderTree,
  compareNames,
  type QuewdFolderNode,
  type QuewdItem,
  toFile,
} from '@app/features/quewd-data/model';
import { useQuewdFiles, useQuewdItems } from '@app/features/quewd-data/queries';
import {
  openQuewdFolder,
  quewdFolderId,
  quewdFolderOpen,
  setAssetsSideView,
} from '@app/features/quewd-data/sounds-open';
import { createMemo } from 'solid-js';
import { useDriveView } from '../../context/drive-context';
import { resolveClientsRootId } from '../../core/asset-categories';
import { splitOwnedAndSharedFolders } from '../../core/drive-items';
import { rememberedClientsRoot } from '../../primitives/client-folder-tasks-app';

// The sidebar, header, cards and page each ask for the tree. Built once per
// answer: at 25,000 folders a build took about 280 ms.
const trees = new WeakMap<readonly QuewdItem[], QuewdFolderNode[]>();
function folderTreeOf(items: readonly QuewdItem[]): QuewdFolderNode[] {
  let tree = trees.get(items);
  if (!tree) {
    tree = buildFolderTree(items as QuewdItem[], []);
    trees.set(items, tree);
  }
  return tree;
}

let lastPairing:
  | { key: string; roots: QuewdFolderNode[]; twins: FolderTwins }
  | undefined;
function pairOnce(
  owned: Parameters<typeof pairFolders>[0],
  roots: QuewdFolderNode[],
  clientsRootId: string | undefined
): FolderTwins {
  const key = `${clientsRootId ?? ''}|${owned
    .map((folder) => `${folder.id}:${folder.parentId ?? ''}:${folder.name}`)
    .join('/')}`;
  if (lastPairing?.roots === roots && lastPairing.key === key)
    return lastPairing.twins;
  const twins = pairFolders(owned, roots, clientsRootId);
  lastPairing = { key, roots, twins };
  return twins;
}

/** The imported quewd.com folders, paired with the person's own V2 folders. */
export function useImportedFolders() {
  const { state, sidebar, actions } = useDriveView();
  const folders = useQuewdItems('folder');

  const owned = createMemo(
    () => splitOwnedAndSharedFolders(sidebar.folders(), actions.userId()).owned
  );
  const clientsRootId = createMemo(() =>
    resolveClientsRootId(
      owned(),
      actions.userId(),
      rememberedClientsRoot(actions.userId())
    )
  );
  const roots = createMemo(() => folderTreeOf(folders.items()));
  const twins = createMemo(() => pairOnce(owned(), roots(), clientsRootId()));

  /**
   * Shows an imported folder over the Assets root, not over the Trash, folder
   * or filter that was open before.
   */
  const openImported = (id: string) => {
    // The folder first, so the step to the Assets root carries it in its
    // address: one step in the history, not two.
    openQuewdFolder(id);
    state.selectTab('owned');
  };

  /** Opens an imported folder: as its V2 folder when it has one. */
  const open = (id: string) => {
    const native = twins().nativeFor(id);
    if (!native) {
      openImported(id);
      return;
    }
    setAssetsSideView(undefined);
    state.selectFolder(native);
  };

  const importedClients = () =>
    roots().find((node) => node.name.trim().toLowerCase() === 'clients');

  /** Opens Clients, whichever side it lives on. */
  const openClients = (): boolean => {
    const native = clientsRootId();
    const imported = importedClients();
    if (native) {
      setAssetsSideView(undefined);
      state.selectFolder(native);
    } else if (imported) openImported(imported.id);
    return Boolean(native ?? imported);
  };

  return {
    folders,
    owned,
    roots,
    twins,
    open,
    openClients,
    importedClients,
    /** Whether this imported folder is the page showing. */
    isActive: (id: string) => {
      if (quewdFolderOpen()) return quewdFolderId() === id;
      const native = twins().nativeFor(id);
      return Boolean(native) && state.projectId() === native;
    },
    /** The open imported folder and those above it; empty on any other page. */
    trail: createMemo(() => {
      const id = quewdFolderId();
      return quewdFolderOpen() && id ? twins().trail(id) : [];
    }),
  };
}

/**
 * What quewd.com holds for the V2 folder on screen: the imported folder at the
 * same path, or the imported top-level folders on the Assets root listing. A
 * search or filter lists matches only, so it shows nothing here.
 */
export function useImportedContents(options: { listsMatches: () => boolean }) {
  const { state } = useDriveView();
  const imported = useImportedFolders();
  const isRoot = () => {
    const { location } = state.value();
    return (
      (location.kind === 'tab' && location.tab === 'owned') ||
      (location.kind === 'folder' && location.id === null)
    );
  };
  const applies = () => {
    if (options.listsMatches()) return false;
    const id = state.projectId();
    return id ? imported.owned().some((folder) => folder.id === id) : isRoot();
  };

  // Only the files of the folder on screen, not the whole library.
  const files = useQuewdFiles(() => {
    if (!applies() || !imported.folders.ready()) return undefined;
    const id = state.projectId();
    if (!id) return 'loose';
    const node = imported.twins().importedFor(id);
    return node && { folderId: node.id };
  });

  const contents = createMemo(() => {
    if (!applies() || !imported.folders.ready()) return undefined;
    const twins = imported.twins();
    const id = state.projectId();
    const node = id ? twins.importedFor(id) : undefined;
    if (id && !node) return undefined;
    const children = node
      ? node.children
      : imported.roots().filter((root) => root !== imported.importedClients());
    const listed = node
      ? files.items().filter((item) => item.metadata.folderId === node.id)
      : files.items().filter((item) => {
          const folderId = item.metadata.folderId;
          return typeof folderId !== 'string' || !twins.node(folderId);
        });
    return {
      subject: node?.id ?? 'root',
      children: importedOnly(children, twins),
      files: listed.map(toFile).sort(compareNames),
    };
  });

  const loading = () => {
    if (!applies()) return false;
    if (!imported.folders.ready()) return !imported.folders.error();
    return contents() !== undefined && !files.ready() && !files.error();
  };
  const failed = () =>
    applies() &&
    (imported.folders.ready()
      ? contents() !== undefined && !files.ready() && files.error()
      : imported.folders.error());

  return {
    contents,
    loading,
    failed,
    /** Whether the folder is not empty after all, or may not be. */
    present: () => {
      const found = contents();
      return (
        loading() ||
        failed() ||
        Boolean(found && (found.children.length || found.files.length))
      );
    },
    open: imported.open,
    retry: () => {
      imported.folders.retry();
      files.retry();
    },
  };
}

export type ImportedContents = ReturnType<typeof useImportedContents>;
