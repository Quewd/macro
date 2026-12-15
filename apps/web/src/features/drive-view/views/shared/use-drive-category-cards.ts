import { setAssetsSideView } from '@app/features/quewd-data/sounds-open';
import { t } from '@app/lib/i18n';
import ClockIcon from '@icon/system/regular/clock.svg';
import FolderIcon from '@icon/system/regular/folder.svg';
import ImagesIcon from '@icon/system/regular/images.svg';
import RecordIcon from '@icon/system/regular/record.svg';
import StarIcon from '@icon/system/regular/star.svg';
import UsersIcon from '@icon/system/regular/users.svg';
import { type Component, createMemo } from 'solid-js';
import { useDriveView } from '../../context/drive-context';
import { resolveClientsRootId } from '../../core/asset-categories';
import {
  countDirectSubfolders,
  splitOwnedAndSharedFolders,
  topLevelFolders,
} from '../../core/drive-items';
import { useDriveFilters } from '../../filters/use-drive-filters';
import { rememberedClientsRoot } from '../../primitives/client-folder-tasks-app';

/** The Type-facet options that make up the Media category (the facet has no
 * distinct audio/text option yet; Effects — LUTs/Overlays/Transitions — are
 * library side views, not Drive files, so a full Media view is still to come). */
const MEDIA_TYPE_OPTION_IDS = ['file-image', 'file-video'] as const;

export type DriveCategoryCard = {
  id:
    | 'recent'
    | 'favorites'
    | 'clients'
    | 'projects'
    | 'recordings'
    | 'shared'
    | 'media';
  label: string;
  icon: Component<{ class?: string }>;
  /** Shown as a pill when greater than zero; omit for views without a count. */
  count?: number;
  onOpen: () => void;
};

/**
 * The Assets-root landing cards: the sidebar's top-level entries, listed
 * alphabetically by label (Eric: "make these alphabetical"). The single source
 * of truth for the set and labels, so the landing and the sidebar never drift.
 * "All" is omitted (it is the root you are on). The individual type/library
 * filter rows (Images/Videos/Audio/Text/LUTs/Overlays/Transitions) are folded
 * into the one Media card here and stay reachable in the filter drawer.
 */
export function useDriveCategoryCards() {
  const { state, sidebar, actions } = useDriveView();
  const filters = useDriveFilters();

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
    return topLevelFolders(owned).filter((folder) => folder.id !== rootId)
      .length;
  });

  const clientCount = createMemo(() => {
    const rootId = clientsRoot()?.id;
    if (!rootId) return 0;
    return countDirectSubfolders(sidebar.folders()).get(rootId) ?? 0;
  });

  return createMemo<DriveCategoryCard[]>(() => {
    const cards: DriveCategoryCard[] = [
      {
        id: 'recent',
        label: t('drive.recent'),
        icon: ClockIcon,
        onOpen: () => {
          setAssetsSideView(undefined);
          state.selectTab('recent');
        },
      },
      {
        id: 'favorites',
        label: t('drive.sidebarFavorites'),
        icon: StarIcon,
        count: sidebar.favorites().length,
        onOpen: () => {
          setAssetsSideView(undefined);
          state.selectTab('starred');
        },
      },
      {
        id: 'clients',
        label: t('drive.sidebarClients'),
        icon: UsersIcon,
        count: clientCount(),
        onOpen: () => {
          setAssetsSideView(undefined);
          const root = clientsRoot();
          if (root) state.selectFolder(root.id);
          else state.openRootFiles();
        },
      },
      {
        id: 'projects',
        label: t('drive.sidebarProjects'),
        icon: FolderIcon,
        count: projectCount(),
        onOpen: () => {
          setAssetsSideView(undefined);
          state.openRootFiles();
        },
      },
      {
        id: 'recordings',
        label: t('drive.sidebarRecordings'),
        icon: RecordIcon,
        onOpen: () => setAssetsSideView('recordings'),
      },
      {
        id: 'shared',
        label: t('drive.sidebarShared'),
        icon: UsersIcon,
        onOpen: () => {
          setAssetsSideView(undefined);
          state.selectTab('shared');
        },
      },
      {
        // Media gathers the media file types. Opening it applies the Type facet
        // so the Assets root lists your media; the filter chip then drives it
        // (a dedicated Media view with Effects and per-type sections comes next).
        id: 'media',
        label: t('drive.sidebarMedia'),
        icon: ImagesIcon,
        onOpen: () => {
          setAssetsSideView(undefined);
          state.selectTab('owned');
          filters.setGroupSelection('type', [...MEDIA_TYPE_OPTION_IDS]);
        },
      },
    ];
    return cards.sort((a, b) => a.label.localeCompare(b.label));
  });
}
