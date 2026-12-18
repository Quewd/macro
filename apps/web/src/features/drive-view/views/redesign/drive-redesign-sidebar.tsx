import { createDragAutoScroll } from '@app/components/drag-drop/create-drag-auto-scroll';
import {
  CollapsibleSection,
  ListFilterDropdown,
  SearchBar,
  ViewSidebar,
} from '@app/components/view-shell';
import { SIDEBAR_SECTION_DRAG_TYPE } from '@app/components/view-shell/core/section-order';
import { NavigationPanelSearch } from '@app/components/view-shell/NavigationPanelSlots';
import { PanelFilterTrigger } from '@app/components/view-shell/PanelFilterTrigger';
import { onTreeKeyDown } from '@app/components/view-shell/tree-keys';
import { useInNavigationPanel } from '@app/components/view-shell/view-shell-context';
import { ConnectorImportSidebar } from '@app/features/connector-import/connector-import';
import { FavoriteContextMenu } from '@app/features/favorites/FavoriteContextMenu';
import { FavoriteIcon } from '@app/features/favorites/FavoriteIcon';
import { FavoriteUnreadIndicator } from '@app/features/favorites/FavoriteUnreadIndicator';
import { createFolderDropTargets } from '@app/features/next-soup/actions';
import { createOpenFolders } from '@app/features/quewd-data/open-folders';
import {
  QuewdCategoryRows,
  QuewdRefreshRow,
  useQuewdCategories,
} from '@app/features/quewd-data/QuewdCategoryFolders';
import {
  type AssetsSideView,
  assetsFoldersOpen,
  assetsSheetOpen,
  assetsSideView,
  setAssetsPanel,
  setAssetsSheetOpen,
  setAssetsSideView,
} from '@app/features/quewd-data/sounds-open';
import { SidebarRoutineSuggestions } from '@app/features/routine-suggestions/routine-suggestions';
import {
  PlayCircleIcon,
  TutorialSidebarItem,
  tutorialAvailable,
} from '@app/features/video-tutorials';
import { t } from '@app/lib/i18n';
import { useFavoriteDisplayName } from '@app/util/favorites';
import { useSplitPanel } from '@components/app/split-layout/layoutUtils';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { isEntityDragData } from '@entity';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import ClockIcon from '@icon/system/regular/clock.svg';
import FolderIcon from '@icon/system/regular/folder.svg';
import ImagesIcon from '@icon/system/regular/images.svg';
import SearchIcon from '@icon/system/regular/magnifying-glass.svg';
import PlusIcon from '@icon/system/regular/plus.svg';
import RecordIcon from '@icon/system/regular/record.svg';
import SquaresFourIcon from '@icon/system/regular/squares-four.svg';
import StarIcon from '@icon/system/regular/star.svg';
import TrashIcon from '@icon/system/regular/trash-simple.svg';
import UploadIcon from '@icon/system/regular/upload-simple.svg';
import UsersIcon from '@icon/system/regular/users.svg';
import type { Favorite } from '@service-storage/generated/schemas/favorite';
import { createDroppable, useDragDropContext } from '@thisbeyond/solid-dnd';
import { Button, cn } from '@ui';
import {
  type Component,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  type JSX,
  on,
  onCleanup,
  onMount,
  type ParentProps,
  Show,
} from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { InlineNameInput } from '../../components/redesign/inline-name-input';
import { RedesignFolderTree } from '../../components/redesign/redesign-folder-tree';
import { useDriveView } from '../../context/drive-context';
import { useDriveRedesign } from '../../context/drive-redesign-context';
import type { DriveFolderMetadata } from '../../context/drive-source';
import {
  CLIENTS_FOLDER_NAME,
  resolveClientsRootId,
  splitAssetCategories,
} from '../../core/asset-categories';
import {
  countDirectSubfolders,
  splitOwnedAndSharedFolders,
} from '../../core/drive-items';
import { isOptimisticFolderId } from '../../core/drive-optimistic-folders';
import {
  buildFolderTree,
  filterFolderTree,
  folderAncestors,
} from '../../core/folder-tree';
import type { DriveFolderNode, DriveTab } from '../../core/types';
import { DriveLocationMenu } from '../../drive-location-menu';
import { DriveRedesignCreateMenu } from '../../drive-redesign-create-menu';
import { useDriveFilters } from '../../filters/use-drive-filters';
import {
  rememberClientsRoot,
  rememberedClientsRoot,
} from '../../primitives/client-folder-tasks-app';
import { createDriveFolderSearch } from '../../primitives/drive-folder-search';
import {
  MEDIA_TYPE_OPTION_IDS,
  useOpenMedia,
} from '../shared/use-drive-category-cards';
import { folderToProjectEntity } from '../shared/use-drive-display-items';
import { useImportedFolders } from '../shared/use-imported-folders';

// The sections among the open folder ids; no folder id has a colon.
const CLIENTS = 'section:clients';
const PROJECTS = 'section:projects';
const FAVORITES = 'section:favorites';
const SHARED = 'section:shared';

function DriveSidebarFavorite(props: {
  favorite: Favorite;
  onNavigate?: () => void;
}) {
  const { actions } = useDriveView();
  const name = useFavoriteDisplayName(props.favorite);

  return (
    <FavoriteContextMenu favorite={props.favorite} triggerClass="block">
      <ViewSidebar.Item
        title={name()}
        onClick={(event) => {
          actions.openFavorite(props.favorite, name(), event);
          props.onNavigate?.();
        }}
      >
        <ViewSidebar.Icon>
          <FavoriteIcon favorite={props.favorite} class="size-4" />
        </ViewSidebar.Icon>
        <span class="truncate">{name()}</span>
        <FavoriteUnreadIndicator favorite={props.favorite} />
      </ViewSidebar.Item>
    </FavoriteContextMenu>
  );
}

/**
 * An Assets row's leading glyph, as on quewd.com. Shared sidebar rows show
 * none (ViewSidebar.Icon renders nothing), so Assets draws its own.
 */
function RowIcon(props: ParentProps) {
  return (
    <span
      class="flex size-4 shrink-0 items-center justify-center text-ink-muted"
      aria-hidden="true"
    >
      {props.children}
    </span>
  );
}

function TrashNavDropItem(props: { active: boolean; onClick: () => void }) {
  const { host } = useDriveRedesign();
  const dragContext = useDragDropContext();
  const droppableId = `drive-sidebar-trash-drop-${createUniqueId()}`;

  const trashableEntities = (data: unknown) => {
    if (!isEntityDragData(data) || data.operation() !== 'move') return [];
    const dragged = data.selection?.entities() ?? [data];
    return dragged.filter((entity) => host.canMutateEntity(entity));
  };

  const droppable = dragContext
    ? createDroppable(droppableId, {
        isDropTargetDisabled: () =>
          trashableEntities(dragContext[0].active.draggable?.data).length === 0,
      })
    : undefined;

  if (dragContext) {
    const [, { onDragEnd }] = dragContext;
    onDragEnd(({ draggable, droppable: target }) => {
      if (target?.id !== droppableId) return;
      const data = draggable.data;
      const trashable = trashableEntities(data);
      if (trashable.length === 0) return;
      if (isEntityDragData(data)) data.selection?.clear();
      fireAndForget(
        host.trashEntitiesWithUndo(trashable),
        'drive-sidebar-trash-drop'
      );
    });
  }

  const isDragOverTrash = () => {
    if (!droppable?.isActiveDroppable || !dragContext) return false;
    return trashableEntities(dragContext[0].active.draggable?.data).length > 0;
  };

  return (
    <DriveLocationMenu location={{ kind: 'tab', tab: 'trash' }}>
      <div
        ref={(el) => droppable?.ref(el)}
        class={cn(
          'rounded-lg transition-colors',
          isDragOverTrash() &&
            'bg-failure/10 outline-2 -outline-offset-2 outline-failure-ink'
        )}
      >
        <ViewSidebar.Item active={props.active} onClick={props.onClick}>
          <RowIcon>
            <TrashIcon class="size-4 shrink-0" aria-hidden="true" />
          </RowIcon>
          <span class="truncate">{t('drive.trash')}</span>
        </ViewSidebar.Item>
      </div>
    </DriveLocationMenu>
  );
}

/** The side views that open from the Media page. */
const MEDIA_SIDE_VIEWS: readonly AssetsSideView[] = [
  'media',
  'sounds',
  'luts',
  'overlays',
  'transitions',
];

function RowCount(props: { count: number }) {
  return (
    <Show when={props.count > 0}>
      <span class="shrink-0 rounded-full bg-edge-muted px-1.5 text-[11px] leading-4 tabular-nums text-ink-subtle">
        {props.count}
      </span>
    </Show>
  );
}

/**
 * A folder category (Clients or Projects): a row with its count, a + that
 * makes a folder in it, and a chevron that shows its folders.
 */
function CategoryRow(props: {
  category: 'clients' | 'projects';
  icon: Component<{ class?: string }>;
  label: string;
  addLabel: string;
  count: number;
  active: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onClick: () => void;
  onAdd: () => void;
  /** Projects carries the folder search for every folder list. */
  search?: { label: string; onToggle: () => void };
  children: JSX.Element;
}) {
  return (
    <div class="min-w-0" data-assets-category={props.category}>
      <div class="relative min-w-0">
        <ViewSidebar.Item
          active={props.active}
          onClick={props.onClick}
          class={cn('pr-16 touch:pr-22', props.search && 'pr-22 touch:pr-30')}
        >
          <RowIcon>
            <Dynamic
              component={props.icon}
              class="size-4 shrink-0"
              aria-hidden="true"
            />
          </RowIcon>
          <span class="min-w-0 flex-1 truncate">{props.label}</span>
          <RowCount count={props.count} />
        </ViewSidebar.Item>
        <span class="absolute right-(--sidebar-action-inset) top-1/2 flex -translate-y-1/2 items-center">
          <Show when={props.search}>
            {(search) => (
              <ViewSidebar.Control
                class="rounded-md"
                aria-label={search().label}
                onClick={search().onToggle}
              >
                <SearchIcon class="size-3 touch:size-4" />
              </ViewSidebar.Control>
            )}
          </Show>
          <ViewSidebar.Control
            class="rounded-md"
            aria-label={props.addLabel}
            onClick={props.onAdd}
          >
            <PlusIcon class="size-3 touch:size-4" />
          </ViewSidebar.Control>
          <ViewSidebar.Control
            class="rounded-md"
            aria-label={`${props.open ? 'Collapse' : 'Expand'} ${props.label}`}
            aria-expanded={props.open}
            onClick={() => props.onOpenChange(!props.open)}
          >
            <CaretDownIcon
              class={cn(
                'size-3 touch:size-4 transition-transform -rotate-90',
                props.open && 'rotate-0'
              )}
            />
          </ViewSidebar.Control>
        </span>
      </div>
      <ViewSidebar.Branch open={props.open}>
        {props.children}
      </ViewSidebar.Branch>
    </div>
  );
}

/** The import card sits just above Trash, both at the bottom. */
export function DriveSidebarFooter(props: { onNavigate?: () => void }) {
  return (
    <div class="mt-auto flex flex-col gap-(--sidebar-section-gap)">
      <DriveImportPromotion />
      <DriveSidebarTrash onNavigate={props.onNavigate} />
    </div>
  );
}

export function DriveSidebarTrash(props: { onNavigate?: () => void }) {
  const { state } = useDriveView();
  const isTrash = () => {
    const loc = state.value().location;
    return !assetsSideView() && loc.kind === 'tab' && loc.tab === 'trash';
  };
  return (
    <ViewSidebar.Nav aria-label={t('drive.trash')} class="mt-auto">
      <TrashNavDropItem
        active={isTrash()}
        onClick={() => {
          setAssetsSideView(undefined);
          state.selectTab('trash');
          props.onNavigate?.();
        }}
      />
    </ViewSidebar.Nav>
  );
}

export function DriveRedesignSidebarContent(props: {
  onNavigate?: () => void;
}) {
  const { state, sidebar, actions } = useDriveView();
  const { inlineEdit, host } = useDriveRedesign();
  const panel = useSplitPanel();

  const createDropTarget = createFolderDropTargets({
    onMove: host.moveEntitiesWithUndo,
  });
  const rootDropTarget = createDropTarget?.(() => null);

  const foldersById = createMemo(() => {
    const map = new Map<string, DriveFolderMetadata>();
    for (const folder of sidebar.folders()) map.set(folder.id, folder);
    return map;
  });

  const subfolderCounts = createMemo(() =>
    countDirectSubfolders(sidebar.folders())
  );

  const folderSearch = createDriveFolderSearch();
  const searching = () => Boolean(folderSearch.query().trim());
  const split = createMemo(() =>
    splitOwnedAndSharedFolders(sidebar.folders(), actions.userId())
  );
  const owned = createMemo(() => split().owned);
  // The search belongs to Projects: Clients and Shared are never filtered or
  // opened by it.
  const sharedTree = createMemo(() => buildFolderTree(split().shared));
  const clientsRoot = createMemo(() => {
    const id = resolveClientsRootId(
      owned(),
      actions.userId(),
      rememberedClientsRoot(actions.userId())
    );
    return id ? owned().find((folder) => folder.id === id) : undefined;
  });
  // Remember Clients by id (device storage), so a later rename keeps it.
  createEffect(
    on(clientsRoot, (root) => {
      const userId = actions.userId();
      if (root && userId && !isOptimisticFolderId(root.id))
        rememberClientsRoot(userId, root.id);
    })
  );
  const imported = useQuewdCategories(() => folderSearch.query());
  const importedFolders = useImportedFolders();
  const openImported = (id: string) => {
    importedFolders.open(id);
    props.onNavigate?.();
  };
  // An empty V2 folder beside the imported one of its name is that folder: one
  // row, the imported one, which opens both.
  const withoutTwins = (nodes: DriveFolderNode[]) =>
    nodes.filter(
      (node) =>
        node.children.length > 0 ||
        !importedFolders.twins().importedFor(node.id)
    );
  const categories = createMemo(() => {
    const { clients, projects } = splitAssetCategories(
      buildFolderTree(owned()),
      clientsRoot()?.id
    );
    return {
      clients: withoutTwins(clients),
      projects: filterFolderTree(withoutTwins(projects), folderSearch.query()),
    };
  });

  const selectedFolder = () => {
    const loc = state.value().location;
    return loc.kind === 'folder' ? loc.id : undefined;
  };

  const isTabActive = (tab: DriveTab) => {
    if (assetsSideView()) return false;
    const loc = state.value().location;
    if (tab === 'owned' && loc.kind === 'folder' && loc.id === null) {
      return true;
    }
    return loc.kind === 'tab' && loc.tab === tab;
  };

  const inPanel = useInNavigationPanel();
  const navigateTab = (tab: DriveTab) => {
    setAssetsSideView(undefined);
    state.selectTab(tab);
    props.onNavigate?.();
  };

  const isMediaActive = () => {
    const view = assetsSideView();
    if (view) return MEDIA_SIDE_VIEWS.includes(view);
    const { location, facets } = state.value();
    return (
      location.kind === 'tab' &&
      location.tab === 'owned' &&
      Boolean(facets.type?.length) &&
      (facets.type ?? []).every((id) =>
        MEDIA_TYPE_OPTION_IDS.some((media) => media === id)
      )
    );
  };
  const openMedia = useOpenMedia();
  const selectMedia = () => {
    openMedia();
    props.onNavigate?.();
  };

  const openSideView = (view: AssetsSideView) => {
    setAssetsSideView(view);
    props.onNavigate?.();
  };

  const selectFolder = (id: string | null) => {
    setAssetsSideView(undefined);
    state.selectFolder(id);
    props.onNavigate?.();
  };

  /** The folders above the one on screen, with the section they sit in. */
  const path = createMemo((): string[] => {
    const trail = importedFolders.trail();
    const twins = importedFolders.twins();
    if (trail.length > 0) {
      const above = trail
        .slice(0, -1)
        .flatMap(({ id }) => [id, twins.nativeFor(id) ?? []].flat());
      if (trail[0] !== importedFolders.importedClients())
        return [PROJECTS, ...above];
      return trail.length > 1 ? [CLIENTS, ...above] : [];
    }
    const id = assetsSideView() ? undefined : selectedFolder();
    if (!id || id === clientsRoot()?.id) return [];
    const above = folderAncestors(sidebar.folders(), id).map(
      (folder) => folder.id
    );
    const section = split().shared.some((folder) => folder.id === id)
      ? SHARED
      : above.some((folder) => folder === clientsRoot()?.id)
        ? CLIENTS
        : PROJECTS;
    return [
      section,
      ...above
        .slice(0, -1)
        .flatMap((folder) =>
          [folder, twins.importedFor(folder)?.id ?? []].flat()
        ),
    ];
  });
  const folders = createOpenFolders(path);
  const expandFolder = (id: string) => folders.setOpen(id, true);
  // A search holds these branches open, so a press then changes nothing.
  const toggleFolder = (id: string) => {
    if (!searching()) folders.toggle(id);
  };
  const favoritesOpen = () => folders.isOpen(FAVORITES);
  // The folder search shows Projects without opening it for good; closing
  // Projects ends it. It never opens or closes Clients.
  const sectionOpen = (id: string) =>
    folders.isOpen(id) || (id === PROJECTS && folderSearch.isOpen());
  const setSectionOpen = (id: string, open: boolean) => {
    if (!open && id === PROJECTS && folderSearch.isOpen())
      folderSearch.toggle();
    folders.setOpen(id, open);
  };

  const openProjects = () => {
    setAssetsSideView(undefined);
    state.openRootFiles();
    props.onNavigate?.();
  };
  const isProjectsActive = () =>
    isTabActive('owned') &&
    state.value().rootView === 'files' &&
    !state.value().facets.type?.length;

  const renamingSidebarId = () => {
    const target = inlineEdit.renaming();
    return target?.surface === 'sidebar' ? target.id : undefined;
  };

  const creatingSidebarParentId = () => {
    const target = inlineEdit.creatingFolder();
    return target?.surface === 'sidebar' ? target.parentId : undefined;
  };

  const commitSidebarRename = async (id: string, nextName: string) => {
    const folder = foldersById().get(id);
    if (!folder) {
      inlineEdit.cancelRename();
      return;
    }
    await inlineEdit.runCommit(() =>
      host.renameEntityInline(folderToProjectEntity(folder), nextName)
    );
  };

  const commitSidebarCreate = async (parentId: string | null, name: string) => {
    await inlineEdit.runCommit(async () => {
      if (parentId) expandFolder(parentId);
      return (await host.createFolderInline(name, parentId)) !== undefined;
    });
  };

  const creatingInClients = () => {
    const root = clientsRoot();
    return Boolean(root && creatingSidebarParentId() === root.id);
  };

  // The Clients folder being made by +, so a second + waits for its real id.
  let creatingClientsRoot: Promise<string | undefined> | undefined;
  const makeClientsRoot = async () => {
    const id = await host.createFolderInline(CLIENTS_FOLDER_NAME, null);
    const userId = actions.userId();
    if (id && userId) rememberClientsRoot(userId, id);
    return id;
  };

  /** + on Clients: a client folder, inside Clients (made first if missing). */
  const addClientFolder = async () => {
    expandFolder(CLIENTS);
    const known = clientsRoot()?.id;
    let rootId = known && !isOptimisticFolderId(known) ? known : undefined;
    if (!rootId && known && !creatingClientsRoot) {
      // Clients is still saving from another surface: say so, don't guess.
      toast.alert(t('drive.clientsRootPending'));
      return;
    }
    if (!rootId) {
      creatingClientsRoot ??= makeClientsRoot();
      rootId = await creatingClientsRoot;
      creatingClientsRoot = undefined;
    }
    if (!rootId) return;
    inlineEdit.startCreateFolder({ parentId: rootId, surface: 'sidebar' });
  };

  const addProjectFolder = () => {
    expandFolder(PROJECTS);
    inlineEdit.startCreateFolder({ parentId: null, surface: 'sidebar' });
  };

  const folderTree = (nodes: () => DriveFolderNode[], searchable = false) => (
    <RedesignFolderTree
      nodes={nodes()}
      foldersById={foldersById()}
      subfolderCounts={subfolderCounts()}
      selectedId={selectedFolder()}
      expandedIds={folders.ids()}
      searching={searchable && searching()}
      userId={actions.userId()}
      splitId={panel?.handle.id}
      locationMenu={DriveLocationMenu}
      createDropTarget={createDropTarget}
      renamingId={renamingSidebarId()}
      creatingParentId={creatingSidebarParentId()}
      inlinePending={inlineEdit.isPending()}
      onToggle={searchable ? toggleFolder : folders.toggle}
      onExpand={expandFolder}
      onSelect={selectFolder}
      onStartCreateSubfolder={(parentId) =>
        inlineEdit.startCreateFolder({ parentId, surface: 'sidebar' })
      }
      onCommitRename={commitSidebarRename}
      onCancelRename={inlineEdit.cancelRename}
      onCommitCreateFolder={commitSidebarCreate}
      onCancelCreateFolder={inlineEdit.cancelCreateFolder}
    />
  );

  /** The new folder's own row stands in while its name is written. */
  const newFolderRow = (parentId: () => string | null) => (
    <Show when={creatingSidebarParentId() === parentId()}>
      <div
        class={cn(
          'mb-0.5 flex h-(--sidebar-row-height) items-center gap-1.5 px-2',
          inlineEdit.isPending() && 'hidden'
        )}
      >
        <FolderIcon class="size-4 shrink-0 text-accent" />
        <InlineNameInput
          initialValue=""
          isFolder
          placeholder={t('drive.folderNamePlaceholder')}
          ariaLabel={t('drive.newFolderInputLabel')}
          disabled={inlineEdit.isPending()}
          onCommit={(name) => commitSidebarCreate(parentId(), name)}
          onCancel={inlineEdit.cancelCreateFolder}
        />
      </div>
    </Show>
  );

  const foldersState = (content: JSX.Element) => (
    <Show
      when={!sidebar.foldersLoading()}
      fallback={
        <p role="status" class="px-3 py-1.5 text-xs text-ink-muted">
          {t('drive.loadingMore')}
        </p>
      }
    >
      <Show
        when={!sidebar.foldersError()}
        fallback={
          <div class="flex flex-col items-start gap-1.5 p-3 text-xs text-ink-muted">
            <span>{t('drive.loadFailed')}</span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() =>
                fireAndForget(sidebar.retryFolders(), 'drive-redesign')
              }
            >
              {t('drive.tryAgain')}
            </Button>
          </div>
        }
      >
        {content}
      </Show>
    </Show>
  );

  const isAllActive = () =>
    isTabActive('owned') &&
    !state.value().facets.type?.length &&
    !isProjectsActive();
  const toggleSheet = () => setAssetsSheetOpen(!assetsSheetOpen());
  // In the side panel the Assets row closes them; elsewhere the All row does.
  const sectionsShown = () => inPanel() || assetsSheetOpen();

  const rows = () => (
    <>
      <ViewSidebar.Nav
        aria-label={t('viewMenus.driveViews')}
        onKeyDown={onTreeKeyDown}
      >
        {/* The side panel's Assets row is All; its folders follow. */}
        <Show when={!inPanel()}>
          <DriveLocationMenu location={{ kind: 'tab', tab: 'owned' }}>
            <div
              ref={(el) => rootDropTarget?.ref(el)}
              class={cn(
                'rounded-lg transition-colors',
                rootDropTarget?.isOver() &&
                  'bg-accent/12 outline-2 -outline-offset-2 outline-accent'
              )}
            >
              {/* The chevron closes and opens the folders below. The name only goes
                  there: a tap on it also closes the sheet, so folding would not be seen. */}
              <ViewSidebar.TreeItem
                label={t('drive.sidebarAll')}
                active={isAllActive()}
                expanded={assetsSheetOpen()}
                onToggle={toggleSheet}
                onClick={() => navigateTab('owned')}
              >
                <RowIcon>
                  <SquaresFourIcon class="size-4 shrink-0" aria-hidden="true" />
                </RowIcon>
                <span class="truncate">{t('drive.sidebarAll')}</span>
              </ViewSidebar.TreeItem>
            </div>
          </DriveLocationMenu>
        </Show>
        <Show when={sectionsShown()}>
          <CategoryRow
            category="clients"
            icon={UsersIcon}
            label={t('drive.sidebarClients')}
            addLabel={t('drive.newClientFolder')}
            count={categories().clients.length + imported.clients().length}
            active={
              !assetsSideView() &&
              Boolean(clientsRoot()) &&
              selectedFolder() === clientsRoot()?.id
            }
            open={sectionOpen(CLIENTS)}
            onOpenChange={(open) => setSectionOpen(CLIENTS, open)}
            onClick={() => {
              if (importedFolders.openClients()) props.onNavigate?.();
            }}
            onAdd={() =>
              fireAndForget(addClientFolder(), 'drive-sidebar-add-client')
            }
          >
            {foldersState(
              <>
                {newFolderRow(() => clientsRoot()?.id ?? '')}
                {folderTree(() => categories().clients)}
                <QuewdCategoryRows
                  category="clients"
                  data={imported}
                  folders={folders}
                  onOpen={openImported}
                  isActive={importedFolders.isActive}
                />
                <Show
                  when={
                    categories().clients.length === 0 &&
                    imported.clients().length === 0 &&
                    !creatingInClients()
                  }
                >
                  <p class="px-3 py-1.5 text-xs text-ink-subtle">
                    {t('drive.clientsEmpty')}
                  </p>
                </Show>
              </>
            )}
          </CategoryRow>
          <DriveLocationMenu location={{ kind: 'tab', tab: 'starred' }}>
            <ViewSidebar.TreeItem
              active={isTabActive('starred')}
              label={t('drive.sidebarFavorites')}
              expanded={favoritesOpen()}
              onToggle={() => folders.toggle(FAVORITES)}
              onClick={() => navigateTab('starred')}
            >
              <RowIcon>
                <StarIcon class="size-4 shrink-0" aria-hidden="true" />
              </RowIcon>
              <span class="min-w-0 flex-1 truncate">
                {t('drive.sidebarFavorites')}
              </span>
              <RowCount count={sidebar.favorites().length} />
            </ViewSidebar.TreeItem>
          </DriveLocationMenu>
          {/* The one favorites spot: the person's favorites, Quewd's library
            and the how-to videos sit under the Favorites row. */}
          <ViewSidebar.Branch
            open={favoritesOpen()}
            data-drive-favorites-branch=""
          >
            <For each={sidebar.favorites()}>
              {(favorite) => (
                <DriveSidebarFavorite
                  favorite={favorite}
                  onNavigate={props.onNavigate}
                />
              )}
            </For>
            <DriveTutorials />
          </ViewSidebar.Branch>
          {/* Images, Videos, Audio, Text, Sounds and the Effects all open from
            the one Media page. */}
          <ViewSidebar.Item active={isMediaActive()} onClick={selectMedia}>
            <RowIcon>
              <ImagesIcon class="size-4 shrink-0" aria-hidden="true" />
            </RowIcon>
            <span class="truncate">{t('drive.sidebarMedia')}</span>
          </ViewSidebar.Item>
          <CategoryRow
            category="projects"
            icon={FolderIcon}
            label={t('drive.sidebarProjects')}
            addLabel={t('drive.newProjectFolder')}
            count={categories().projects.length + imported.projects().length}
            active={isProjectsActive()}
            open={sectionOpen(PROJECTS)}
            onOpenChange={(open) => setSectionOpen(PROJECTS, open)}
            onClick={openProjects}
            onAdd={addProjectFolder}
            search={{
              label: t('drive.searchFolders'),
              onToggle: folderSearch.toggle,
            }}
          >
            {foldersState(
              <>
                <Show when={folderSearch.isOpen()}>
                  <SearchBar
                    label={t('drive.folders')}
                    placeholder={t('drive.folders')}
                    value={folderSearch.query()}
                    onValueChange={folderSearch.setQuery}
                    // Escape and the close action end the search.
                    onEscape={folderSearch.toggle}
                    onClose={folderSearch.toggle}
                    ref={(input: HTMLInputElement) =>
                      queueMicrotask(() => input.focus())
                    }
                    class="mb-2"
                  />
                </Show>
                {newFolderRow(() => null)}
                {folderTree(() => categories().projects, true)}
                <QuewdCategoryRows
                  category="projects"
                  data={imported}
                  folders={folders}
                  onOpen={openImported}
                  isActive={importedFolders.isActive}
                />
                <Show
                  when={
                    categories().projects.length === 0 &&
                    imported.projects().length === 0 &&
                    creatingSidebarParentId() !== null
                  }
                >
                  <p class="px-3 py-1.5 text-xs text-ink-subtle">
                    {t('drive.projectsEmpty')}
                  </p>
                </Show>
                <QuewdRefreshRow data={imported} />
              </>
            )}
          </CategoryRow>
          <DriveLocationMenu location={{ kind: 'tab', tab: 'recent' }}>
            <ViewSidebar.Item
              active={isTabActive('recent')}
              onClick={() => navigateTab('recent')}
            >
              <RowIcon>
                <ClockIcon class="size-4 shrink-0" aria-hidden="true" />
              </RowIcon>
              <span class="truncate">{t('drive.recent')}</span>
            </ViewSidebar.Item>
          </DriveLocationMenu>
          <ViewSidebar.Item
            active={assetsSideView() === 'recordings'}
            onClick={() => openSideView('recordings')}
          >
            <RowIcon>
              <RecordIcon class="size-4 shrink-0" aria-hidden="true" />
            </RowIcon>
            <span class="truncate">{t('drive.sidebarRecordings')}</span>
          </ViewSidebar.Item>
          <DriveLocationMenu location={{ kind: 'tab', tab: 'shared' }}>
            <ViewSidebar.Item
              active={isTabActive('shared')}
              onClick={() => navigateTab('shared')}
            >
              <RowIcon>
                <UsersIcon class="size-4 shrink-0" aria-hidden="true" />
              </RowIcon>
              <span class="truncate">{t('drive.sidebarShared')}</span>
            </ViewSidebar.Item>
          </DriveLocationMenu>
        </Show>
      </ViewSidebar.Nav>
      <Show when={sectionsShown() && split().shared.length > 0}>
        <CollapsibleSection.Root
          sectionId="shared-folders"
          sectionLabel={t('drive.sharedFolders')}
          open={folders.isOpen(SHARED)}
          onOpenChange={(open) => folders.setOpen(SHARED, open)}
        >
          <CollapsibleSection.Header>
            <CollapsibleSection.Trigger>
              <span class="min-w-0 truncate text-[11px] font-medium uppercase tracking-wide text-ink-extra-muted">
                {t('drive.sharedFolders')}
              </span>
              <CollapsibleSection.Indicator />
            </CollapsibleSection.Trigger>
          </CollapsibleSection.Header>
          <CollapsibleSection.Content>
            <ViewSidebar.Nav
              aria-label={t('drive.sharedFolders')}
              onKeyDown={onTreeKeyDown}
            >
              <RedesignFolderTree
                nodes={sharedTree()}
                foldersById={foldersById()}
                subfolderCounts={subfolderCounts()}
                selectedId={selectedFolder()}
                expandedIds={folders.ids()}
                searching={false}
                sharedSection
                userId={actions.userId()}
                splitId={panel?.handle.id}
                locationMenu={DriveLocationMenu}
                createDropTarget={createDropTarget}
                renamingId={renamingSidebarId()}
                inlinePending={inlineEdit.isPending()}
                onToggle={folders.toggle}
                onExpand={expandFolder}
                onSelect={selectFolder}
                onCommitRename={commitSidebarRename}
                onCancelRename={inlineEdit.cancelRename}
                onCommitCreateFolder={commitSidebarCreate}
                onCancelCreateFolder={inlineEdit.cancelCreateFolder}
              />
            </ViewSidebar.Nav>
          </CollapsibleSection.Content>
        </CollapsibleSection.Root>
      </Show>
    </>
  );

  // In the window's panel these rows are the drop-down of its Assets row.
  onMount(() => {
    if (!inPanel()) return;
    const own = { openRoot: () => navigateTab('owned') };
    setAssetsPanel(own);
    onCleanup(() =>
      setAssetsPanel((current) => (current === own ? undefined : current))
    );
  });

  return (
    <Show when={inPanel()} fallback={rows()}>
      <ViewSidebar.Branch open={assetsFoldersOpen()}>
        {rows()}
      </ViewSidebar.Branch>
    </Show>
  );
}

function DriveImportPromotion() {
  const { actions } = useDriveView();
  return (
    <ConnectorImportSidebar
      category="files"
      alternatives={[
        {
          icon: UploadIcon,
          label: t('drive.uploadFiles'),
          description: t('create.guideUploadFiles'),
          onSelect: actions.uploadFiles,
        },
        {
          icon: FolderIcon,
          label: t('drive.uploadFolder'),
          description: t('create.guideUploadFolder'),
          onSelect: actions.uploadFolder,
        },
      ]}
    />
  );
}

/**
 * The how-to videos, closed inside their own row so they never read as
 * folders among the favorites.
 */
function DriveTutorials() {
  const { tutorials } = useDriveView();
  const [open, setOpen] = createSignal(false);
  const toggle = () => setOpen((value) => !value);
  const available = () => tutorials().filter(tutorialAvailable);
  return (
    <Show when={available().length > 0}>
      <ViewSidebar.TreeItem
        label={t('drive.howToVideos')}
        expanded={open()}
        onToggle={toggle}
        onClick={toggle}
      >
        <ViewSidebar.Icon>
          <PlayCircleIcon />
        </ViewSidebar.Icon>
        <span class="truncate">{t('drive.howToVideos')}</span>
      </ViewSidebar.TreeItem>
      <ViewSidebar.Branch open={open()}>
        <For each={available()}>
          {(id) => <TutorialSidebarItem tutorial={id} named />}
        </For>
      </ViewSidebar.Branch>
    </Show>
  );
}

/** The Assets filters, under the sidebar's Filter icon. */
function DriveSidebarFilter() {
  const { state } = useDriveView();
  const filters = useDriveFilters();
  const filterable = () => {
    const { location } = state.value();
    return !(
      location.kind === 'tab' &&
      (location.tab === 'trash' || location.tab === 'starred')
    );
  };
  return (
    <Show when={filterable()}>
      <ListFilterDropdown
        label={t('drive.filterFiles')}
        customTrigger={
          <PanelFilterTrigger
            label={t('drive.filterFiles')}
            activeCount={filters.activeCount()}
          />
        }
        groups={filters.groups()}
        isSelected={filters.isSelected}
        selectedIds={filters.selectedIds}
        onSelectionChange={filters.setSelected}
        onGroupSelectionChange={filters.setGroupSelection}
        onClear={filters.clear}
        clearLabel={t('drive.clearAllFilters')}
      />
    </Show>
  );
}

export function DriveRedesignSidebar(props: {
  onStartInlineFolder: () => void;
}) {
  const { state } = useDriveView();
  const panel = useSplitPanel();
  const inPanel = useInNavigationPanel();
  const [content, setContent] = createSignal<HTMLDivElement>();
  const drag = useDragDropContext();
  if (drag) {
    const [dragState] = drag;
    createDragAutoScroll({
      getViewport: () => {
        if (
          dragState.active.draggable?.data.dragType ===
          SIDEBAR_SECTION_DRAG_TYPE
        ) {
          return;
        }
        return content();
      },
      axis: 'both',
    });
  }

  return (
    <ViewSidebar.Root reorderId="drive" aria-label="Assets navigation">
      <NavigationPanelSearch
        label={t('drive.searchDrivePlaceholder')}
        value={state.value().search}
        onValueChange={state.setSearch}
        focusResults={() => panel?.panelRef()?.focus()}
      />
      <ViewSidebar.Header actions={<DriveSidebarFilter />}>
        <div class="flex min-w-0 items-center gap-1">
          <ViewSidebar.CloseButton />
          <ViewSidebar.Title>{t('drive.driveRoot')}</ViewSidebar.Title>
        </div>
      </ViewSidebar.Header>
      {/* The panel shows New in its own slot, which leaves this one empty. */}
      <ViewSidebar.Primary class={cn(inPanel() && 'pt-0')}>
        <DriveRedesignCreateMenu
          presentation="sidebar"
          onStartInlineFolder={props.onStartInlineFolder}
        />
      </ViewSidebar.Primary>
      {/* In the panel the rows follow the Assets row at the usual spacing. */}
      <ViewSidebar.Content
        ref={setContent}
        class={cn(inPanel() && 'pt-(--sidebar-row-gap)')}
      >
        <DriveRedesignSidebarContent />
        <SidebarRoutineSuggestions surface="files" />
        <DriveSidebarFooter />
      </ViewSidebar.Content>
    </ViewSidebar.Root>
  );
}
