import { importedOnly } from '@app/features/quewd-data/folder-twins';
import { setAssetsSideView } from '@app/features/quewd-data/sounds-open';
import { t } from '@app/lib/i18n';
import { useUserInfo } from '@core/context/user';
import type { ProjectEntity } from '@entity';
import { createMemo } from 'solid-js';
import { useDriveView } from '../../context/drive-context';
import { systemFolderCreated } from '../../core/account-created';
import {
  resolveClientsRootId,
  rootProjectFolders,
} from '../../core/asset-categories';
import {
  countDirectSubfolders,
  splitOwnedAndSharedFolders,
  topLevelFolders,
} from '../../core/drive-items';
import { useDriveFilters } from '../../filters/use-drive-filters';
import { rememberedClientsRoot } from '../../primitives/client-folder-tasks-app';
import { folderToProjectEntity } from './use-drive-display-items';
import { useImportedFolders } from './use-imported-folders';

/** The Type-facet options the Media albums list: Images, Videos, Audio, Text. */
export const MEDIA_TYPE_OPTION_IDS = [
  'file-image',
  'file-video',
  'file-audio',
  'file-text',
] as const;

export type DriveCategoryCard = {
  id:
    | 'recent'
    | 'favorites'
    | 'clients'
    | 'projects'
    | 'recordings'
    | 'shared'
    | 'media'
    | 'sounds'
    | 'luts'
    | 'overlays'
    | 'transitions';
  label: string;
  /** Shown as a pill when greater than zero; omit for views without a count. */
  count?: number;
  /** Account's first folder date: the stand-in for system folders. */
  createdAt?: string;
  onOpen: () => void;
};

/** Opens the Media page with the owned-media query its albums read. */
export function useOpenMedia() {
  const { state } = useDriveView();
  const filters = useDriveFilters();
  return () => {
    setAssetsSideView('media');
    state.selectTab('owned');
    filters.setGroupSelection('type', [...MEDIA_TYPE_OPTION_IDS]);
  };
}

/**
 * The Assets-root landing cards: the sidebar's top-level entries, listed
 * alphabetically by label (Eric: "make these alphabetical"). The single source
 * of truth for the set and labels, so the landing and the sidebar never drift.
 * "All" is omitted (it is the root you are on). The individual type/library
 * filter rows (Images/Videos/Audio/Text/LUTs/Overlays/Transitions) are folded
 * into the one Media card here and stay reachable in the filter drawer.
 */
export function useDriveCategoryCards() {
  const { state, source, sidebar, actions } = useDriveView();
  const userInfo = useUserInfo();
  const openMedia = useOpenMedia();
  const imported = useImportedFolders();

  const clientsRoot = createMemo(() => {
    const owned = splitOwnedAndSharedFolders(
      sidebar.folders(),
      actions.userId()
    ).owned;
    const id = resolveClientsRootId(
      owned,
      actions.userId(),
      rememberedClientsRoot(actions.userId())
    );
    return id ? owned.find((folder) => folder.id === id) : undefined;
  });

  const projectCount = createMemo(() => {
    const owned = splitOwnedAndSharedFolders(
      sidebar.folders(),
      actions.userId()
    ).owned;
    const rootId = clientsRoot()?.id;
    const importedProjects = importedOnly(
      imported.roots().filter((root) => root !== imported.importedClients()),
      imported.twins()
    ).length;
    return (
      topLevelFolders(owned).filter((folder) => folder.id !== rootId).length +
      importedProjects
    );
  });

  const clientCount = createMemo(() => {
    const rootId = clientsRoot()?.id;
    const own = rootId
      ? (countDirectSubfolders(sidebar.folders()).get(rootId) ?? 0)
      : 0;
    return (
      own +
      importedOnly(imported.importedClients()?.children ?? [], imported.twins())
        .length
    );
  });

  return createMemo<DriveCategoryCard[]>(() => {
    const cards: DriveCategoryCard[] = [
      {
        id: 'recent',
        label: t('drive.recent'),
        onOpen: () => {
          setAssetsSideView(undefined);
          state.selectTab('recent');
        },
      },
      {
        id: 'favorites',
        label: t('drive.sidebarFavorites'),
        count: sidebar.favorites().length,
        onOpen: () => {
          setAssetsSideView(undefined);
          state.selectTab('starred');
        },
      },
      {
        id: 'clients',
        label: t('drive.sidebarClients'),
        count: clientCount(),
        onOpen: () => {
          // The Clients folder when there is one (its own address and
          // title), else the empty Clients list.
          if (imported.openClients()) return;
          setAssetsSideView(undefined);
          state.openClientsList();
        },
      },
      {
        id: 'projects',
        label: t('drive.sidebarProjects'),
        count: projectCount(),
        onOpen: () => {
          setAssetsSideView(undefined);
          state.openProjects();
        },
      },
      {
        id: 'recordings',
        label: t('drive.sidebarRecordings'),
        onOpen: () => setAssetsSideView('recordings'),
      },
      {
        id: 'shared',
        label: t('drive.sidebarShared'),
        onOpen: () => {
          setAssetsSideView(undefined);
          state.selectTab('shared');
        },
      },
      {
        // Media opens the Media landing: the owned Images and Videos as labeled
        // albums plus the Effects group (LUTs/Overlays/Transitions). Opening it
        // sets the owned media query the albums read; the landing then splits
        // it by type.
        id: 'media',
        label: t('drive.sidebarMedia'),
        onOpen: openMedia,
      },
    ];
    const accountCreated = systemFolderCreated({
      folders: sidebar.folders().map((folder) => folder.createdAt),
      items: source.items().map((row) => row.entity.createdAt),
      account: userInfo()?.createdAt,
    });
    return cards
      .map((card) => ({ ...card, createdAt: accountCreated }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });
}

export type DriveRootFolder = {
  id: string;
  /** The folder as an entity, for its right-click actions. */
  entity: ProjectEntity;
  label: string;
  createdAt?: string;
  onOpen: () => void;
};

/** The owner's own top-level folders, listed under the Assets root's categories. */
export function useDriveRootFolders() {
  const { state, sidebar, actions } = useDriveView();
  return createMemo<DriveRootFolder[]>(() => {
    const userId = actions.userId();
    const owned = splitOwnedAndSharedFolders(sidebar.folders(), userId).owned;
    const clientsId = resolveClientsRootId(
      owned,
      userId,
      rememberedClientsRoot(userId)
    );
    return rootProjectFolders(owned, userId, clientsId).map((folder) => ({
      id: folder.id,
      entity: folderToProjectEntity(folder),
      label: folder.name,
      createdAt: folder.createdAt,
      onOpen: () => {
        setAssetsSideView(undefined);
        state.selectFolder(folder.id);
      },
    }));
  });
}
