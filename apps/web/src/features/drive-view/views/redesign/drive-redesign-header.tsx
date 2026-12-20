import { useViewControlHotkeys } from '@app/components/view-shell';
import { ListHeader } from '@app/components/view-shell/ListHeader';
import { createFolderDropTargets } from '@app/features/next-soup/actions';
import { AssetsSearchBar } from '@app/features/quewd-data/assets-search-bar';
import { setAssetsSideView } from '@app/features/quewd-data/sounds-open';
import { t } from '@app/lib/i18n';
import { HeaderActionGroup } from '@components/app/HeaderActionGroup';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { createLabelCollapse } from '@core/signal/create-label-collapse';
import { fireAndForget } from '@core/util/fireAndForget';
import ShareIcon from '@icon/share.svg';
import CheckIcon from '@icon/system/regular/check.svg';
import ColumnsIcon from '@icon/system/regular/columns.svg';
import DotsIcon from '@icon/system/regular/dots-three.svg';
import FolderPlusIcon from '@icon/system/regular/folder-plus.svg';
import ListIcon from '@icon/system/regular/list.svg';
import PencilIcon from '@icon/system/regular/pencil-line.svg';
import SortAscIcon from '@icon/system/regular/sort-ascending.svg';
import SortDescIcon from '@icon/system/regular/sort-descending.svg';
import SquaresFourIcon from '@icon/system/regular/squares-four.svg';
import TrashIcon from '@icon/system/regular/trash-simple.svg';
import type { EntityData } from '@entity';
import { Button, ButtonGroup, cn, Dropdown } from '@ui';
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import {
  type RedesignBreadcrumbSegment,
  RedesignBreadcrumbs,
} from '../../components/redesign/redesign-breadcrumbs';
import { useDriveView } from '../../context/drive-context';
import { useDriveRedesign } from '../../context/drive-redesign-context';
import { folderAncestors } from '../../core/folder-tree';
import {
  matchSearchCandidates,
  type SearchCandidate,
} from '../../core/search-suggestions';
import { DRIVE_SORT_OPTIONS, type DriveSort } from '../../core/types';
import { DriveRedesignCreateMenu } from '../../drive-redesign-create-menu';
import { driveTabTitle } from '../shared/drive-tab-title';
import {
  folderToProjectEntity,
  useDriveDisplayItems,
} from '../shared/use-drive-display-items';
import { useImportedFolders } from '../shared/use-imported-folders';
import { DriveActiveFilters, DriveTitleControls } from './drive-filter-bar';

/** The app's own items offered under the search box. */
const NATIVE_SUGGEST_MAX = 6;

/** What the header gives up, in order, when its actions would overflow it. */
const HEADER_COLLAPSE_ORDER = ['viewOptions'] as const;

export function DriveRedesignHeader(props: {
  onStartInlineFolder: () => void;
}) {
  const { state, sidebar, actions } = useDriveView();
  const display = useDriveDisplayItems();
  const { preferences, inlineEdit, host, registerFocusSearch } =
    useDriveRedesign();
  const panel = useSplitPanelOrThrow();
  const createDropTarget = createFolderDropTargets({
    onMove: host.moveEntitiesWithUndo,
  });

  let focusSearchFn: (() => void) | undefined;
  const [filterMenuOpen, setFilterMenuOpen] = createSignal(false);
  // A narrow pane (the desktop window has no minimum width) hides List, Grid
  // and Sort, then the Browse and All files tabs, rather than push New and
  // Search past the header's edge. Each comes back once there is room.
  const [headerActions, setHeaderActions] = createSignal<HTMLDivElement>();
  const collapsed = createLabelCollapse(
    headerActions,
    () => HEADER_COLLAPSE_ORDER,
    { watchContent: true }
  );

  onCleanup(
    registerFocusSearch(() => {
      focusSearchFn?.();
    })
  );

  const location = () => state.value().location;

  const isTrash = () => {
    const loc = location();
    return loc.kind === 'tab' && loc.tab === 'trash';
  };

  const isStarred = () => {
    const loc = location();
    return loc.kind === 'tab' && loc.tab === 'starred';
  };

  const isRecent = () => {
    const loc = location();
    return loc.kind === 'tab' && loc.tab === 'recent';
  };

  const activeViewMode = () => preferences.viewMode();

  const activeFolderId = () => state.projectId();

  const activeFolder = createMemo(() => {
    const id = activeFolderId();
    if (!id) return undefined;
    return sidebar.folders().find((folder) => folder.id === id);
  });

  const ancestors = createMemo(() => {
    const id = activeFolderId();
    if (!id) return [];
    return folderAncestors(sidebar.folders(), id);
  });

  const parentFolder = createMemo(() => {
    const chain = ancestors();
    if (chain.length <= 1) return undefined;
    return chain[chain.length - 2];
  });

  const breadcrumbSegments = createMemo<RedesignBreadcrumbSegment[]>(() => {
    const chain = ancestors();
    if (chain.length === 0) return [];
    const rootSegment: RedesignBreadcrumbSegment = {
      id: 'drive-root',
      label: t('drive.myDrive'),
      folderId: null,
      onSelect: () => state.selectTab('owned'),
    };
    return [
      rootSegment,
      ...chain.map((folder) => ({
        id: folder.id,
        label: folder.name,
        folderId: folder.id,
        onSelect: () => state.selectFolder(folder.id),
      })),
    ];
  });

  // An imported folder is a page of its own over the location beneath it: the
  // path names it, and any step of the path leaves it.
  const imported = useImportedFolders();
  const leaveImported = () => {
    setAssetsSideView(undefined);
    state.selectTab('owned');
  };
  const importedSegments = createMemo<RedesignBreadcrumbSegment[]>(() => {
    const trail = imported.trail();
    if (trail.length === 0) return [];
    return [
      {
        id: 'drive-root',
        label: t('drive.myDrive'),
        folderId: undefined,
        onSelect: leaveImported,
      },
      ...trail.map((folder) => ({
        id: folder.id,
        label: folder.name,
        folderId: undefined,
        onSelect: () => imported.open(folder.id),
      })),
    ];
  });

  const viewTitle = () => {
    const loc = location();
    if (loc.kind === 'folder') return t('drive.myDrive');
    return driveTabTitle(loc.tab);
  };

  const searchPlaceholder = () => {
    if (isTrash()) return t('drive.searchTrashPlaceholder');
    if (isStarred()) return t('drive.searchStarredPlaceholder');
    return t('drive.searchInAssets');
  };

  // While words are typed the page stays put, so the app's own suggestions
  // come from every folder's name and the items already on screen.
  let lastNativeQuery = '';
  const nativeMatches = (query: string) => {
    lastNativeQuery = query;
    const candidates: SearchCandidate<EntityData>[] = [
      ...sidebar.folders().map((folder) => ({
        id: folder.id,
        name: folder.name,
        isFolder: true,
        item: folderToProjectEntity(folder),
      })),
      ...display.items().map((row) => ({
        id: row.id,
        name: row.entity.name,
        isFolder: row.isFolder,
        item: row.entity,
      })),
    ];
    return matchSearchCandidates(query, candidates, NATIVE_SUGGEST_MAX).map(
      (match) => ({
        hit: { id: match.id, name: match.name, isFolder: match.isFolder },
        entity: match.item,
      })
    );
  };

  useViewControlHotkeys({
    scopeId: panel.splitHotkeyScope,
    enabled: () => panel.isPanelActive(),
    search: {
      description: t('drive.searchDrivePlaceholder'),
      run: () => {
        focusSearchFn?.();
        return true;
      },
    },
    filter: {
      description: t('drive.viewOptions'),
      run: () => {
        if (!showFilters()) return false;
        setFilterMenuOpen(true);
        return true;
      },
    },
  });

  const showFilters = () => !isTrash() && !isStarred();
  const showViewModeControls = () => !isTrash();
  const showSortMenu = () => !isTrash() && !isRecent() && !isStarred();

  const currentSortDirectionIcon = () =>
    preferences.sortDirection() === 'asc' ? (
      <SortAscIcon class="size-4" aria-hidden="true" />
    ) : (
      <SortDescIcon class="size-4" aria-hidden="true" />
    );

  return (
    <>
      <ListHeader
        actionsRef={setHeaderActions}
        controlsOpen={filterMenuOpen()}
        title={
          <div class="flex min-w-0 items-center gap-2.5">
            <Show
              when={importedSegments().length === 0 && activeFolder()}
              fallback={
                <Show
                  when={importedSegments().length > 0}
                  fallback={
                    <span class="truncate text-sm font-semibold tracking-[-0.02em] text-ink">
                      {viewTitle()}
                    </span>
                  }
                >
                  <RedesignBreadcrumbs
                    segments={importedSegments()}
                    parentLabel={
                      imported.trail().at(-2)?.name ?? t('drive.myDrive')
                    }
                    onNavigateUp={() => {
                      const above = imported.trail().at(-2);
                      if (above) imported.open(above.id);
                      else leaveImported();
                    }}
                  />
                </Show>
              }
            >
              {(folder) => {
                const folderEntity = () => folderToProjectEntity(folder());
                const canMutate = () => host.canMutateEntity(folderEntity());
                return (
                  <RedesignBreadcrumbs
                    segments={breadcrumbSegments()}
                    createDropTarget={createDropTarget}
                    parentLabel={parentFolder()?.name ?? t('drive.myDrive')}
                    onNavigateUp={() => {
                      const parent = parentFolder();
                      if (parent) state.selectFolder(parent.id);
                      else state.selectTab('owned');
                    }}
                    trailingMenu={
                      <Dropdown placement="bottom-start">
                        <Dropdown.Trigger
                          as={Button}
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t('drive.moreActions')}
                          tooltip={t('drive.moreActions')}
                        >
                          <DotsIcon class="size-4" aria-hidden="true" />
                        </Dropdown.Trigger>
                        <Dropdown.Content class="min-w-48">
                          <Show when={canMutate()}>
                            <Dropdown.Item
                              onSelect={() => props.onStartInlineFolder()}
                            >
                              <FolderPlusIcon
                                class="size-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{t('drive.newSubfolder')}</span>
                            </Dropdown.Item>
                            <Dropdown.Item
                              onSelect={() =>
                                inlineEdit.startRename({
                                  id: folder().id,
                                  name: folder().name,
                                  isFolder: true,
                                  surface: 'sidebar',
                                })
                              }
                            >
                              <PencilIcon
                                class="size-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{t('drive.rename')}</span>
                            </Dropdown.Item>
                          </Show>
                          <Dropdown.Item
                            onSelect={() =>
                              host.shareEntities([folderEntity()])
                            }
                          >
                            <ShareIcon
                              class="size-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>{t('drive.share')}</span>
                          </Dropdown.Item>
                          <Show when={actions.canOpenNewSplit()}>
                            <Dropdown.Item
                              onSelect={() =>
                                host.openFolderInNewSplit(folderEntity())
                              }
                            >
                              <ColumnsIcon
                                class="size-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{t('drive.openInNewSplit')}</span>
                            </Dropdown.Item>
                          </Show>
                          <Show when={canMutate()}>
                            <Dropdown.Separator />
                            <Dropdown.Item
                              class="text-failure-ink"
                              onSelect={() => {
                                const parent = parentFolder();
                                const trashAndLeave = async () => {
                                  const ok = await host.trashEntitiesWithUndo([
                                    folderEntity(),
                                  ]);
                                  if (!ok) return;
                                  if (parent) state.selectFolder(parent.id);
                                  else state.selectTab('owned');
                                };
                                fireAndForget(
                                  trashAndLeave(),
                                  'drive-header-trash-folder'
                                );
                              }}
                            >
                              <TrashIcon
                                class="size-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{t('drive.moveToTrash')}</span>
                            </Dropdown.Item>
                          </Show>
                        </Dropdown.Content>
                      </Dropdown>
                    }
                  />
                );
              }}
            </Show>
          </div>
        }
      >
        <Show when={showFilters()}>
          <DriveTitleControls
            filterOpen={filterMenuOpen()}
            onFilterOpenChange={setFilterMenuOpen}
          />
        </Show>

        {/* A wrapper the header's row keeps, so hiding the group never adds or removes a child. */}
        <div class={cn('contents', collapsed('viewOptions') && 'hidden')}>
          <Show when={showViewModeControls()}>
            <HeaderActionGroup label={t('drive.viewModeLabel')} size="md">
              <ButtonGroup.Button
                size="icon-md"
                aria-label={t('drive.viewList')}
                tooltip={t('drive.viewList')}
                aria-pressed={activeViewMode() === 'list'}
                onClick={() => preferences.setViewMode('list')}
              >
                <ListIcon class="size-4" aria-hidden="true" />
              </ButtonGroup.Button>
              <ButtonGroup.Button
                size="icon-md"
                aria-label={t('drive.viewGrid')}
                tooltip={t('drive.viewGrid')}
                aria-pressed={activeViewMode() === 'grid'}
                onClick={() => preferences.setViewMode('grid')}
              >
                <SquaresFourIcon class="size-4" aria-hidden="true" />
              </ButtonGroup.Button>

              <Show when={showSortMenu()}>
                <Dropdown placement="bottom-end">
                  <Dropdown.Trigger
                    as={ButtonGroup.Button}
                    size="icon-md"
                    aria-label={t('drive.sortBy')}
                    tooltip={t('drive.sortBy')}
                  >
                    {currentSortDirectionIcon()}
                  </Dropdown.Trigger>
                  <Dropdown.Content class="min-w-48">
                    <Dropdown.Group>
                      <Dropdown.GroupLabel>
                        {t('drive.sortBy')}
                      </Dropdown.GroupLabel>
                      <Dropdown.RadioGroup
                        value={state.value().sort}
                        onChange={(value) => state.setSort(value as DriveSort)}
                      >
                        <For each={DRIVE_SORT_OPTIONS}>
                          {(option) => (
                            <Dropdown.RadioItem value={option.id} closeOnSelect>
                              <span class="flex-1">{option.label}</span>
                              <Dropdown.ItemIndicator>
                                <CheckIcon class="size-3.5 text-accent" />
                              </Dropdown.ItemIndicator>
                            </Dropdown.RadioItem>
                          )}
                        </For>
                      </Dropdown.RadioGroup>
                    </Dropdown.Group>
                    <Dropdown.Separator />
                    <Dropdown.Group>
                      <Dropdown.GroupLabel>
                        {t('drive.displayOptions')}
                      </Dropdown.GroupLabel>
                      <Dropdown.Item
                        onSelect={() => preferences.toggleSortDirection()}
                      >
                        <span class="flex-1">
                          {preferences.sortDirection() === 'asc'
                            ? t('drive.sortDirectionAsc')
                            : t('drive.sortDirectionDesc')}
                        </span>
                        {currentSortDirectionIcon()}
                      </Dropdown.Item>
                      <Dropdown.CheckboxItem
                        checked={preferences.foldersFirst()}
                        onChange={preferences.setFoldersFirst}
                      >
                        <span class="flex-1">{t('drive.foldersFirst')}</span>
                        <Dropdown.ItemIndicator>
                          <CheckIcon class="size-3.5 text-accent" />
                        </Dropdown.ItemIndicator>
                      </Dropdown.CheckboxItem>
                    </Dropdown.Group>
                  </Dropdown.Content>
                </Dropdown>
              </Show>
            </HeaderActionGroup>
          </Show>
        </div>

        <Show when={!isTrash()}>
          <DriveRedesignCreateMenu
            presentation="toolbar"
            onStartInlineFolder={props.onStartInlineFolder}
          />
        </Show>
      </ListHeader>

      {/* The one search of Assets, under the path (Trash and Starred filter their own lists live). */}
      <AssetsSearchBar
        value={state.value().search}
        live={isTrash() || isStarred()}
        placeholder={searchPlaceholder()}
        onCommit={state.setSearch}
        native={{
          hits: (query) => nativeMatches(query).map((match) => match.hit),
          open: (id) => {
            const found = nativeMatches(lastNativeQuery).find(
              (match) => match.hit.id === id
            );
            if (!found) return;
            actions.openEntity(found.entity);
            if (found.hit.isFolder) state.setSearch('');
          },
        }}
        registerFocus={(focus) => {
          focusSearchFn = focus;
        }}
      />

      <Show when={showFilters()}>
        <DriveActiveFilters />
      </Show>
    </>
  );
}
