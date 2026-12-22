import { CollectionPanes, ViewShell } from '@app/components/view-shell';
import { FolderDropZone } from '@app/features/next-soup/actions';
import { searchSubmitted } from '@app/features/quewd-data/assets-search-state';
import { startNewFolder } from '@app/features/quewd-data/imported-edit-ui';
import { QuewdFolderView } from '@app/features/quewd-data/imported-files';
import {
  QuewdSearchView,
  searchesLibrary,
} from '@app/features/quewd-data/imported-search';
import { QuewdSounds } from '@app/features/quewd-data/QuewdSounds';
import {
  assetsSideView,
  mediaOpen,
  quewdFolderId,
  quewdFolderOpen,
  soundsOpen,
} from '@app/features/quewd-data/sounds-open';
import { SplitRouter } from '@app/lib/split-router';
import { SplitPanel } from '@components/app/split-panel';
import { createMemo, type JSX, Match, Suspense, Switch } from 'solid-js';
import { DriveFileDropzone } from '../../components/drive-file-dropzone';
import { DriveCategoryCards } from '../../components/redesign/drive-category-cards';
import { useDriveView } from '../../context/drive-context';
import { useDriveRedesign } from '../../context/drive-redesign-context';
import { driveLocationBreadcrumbs } from '../../core/breadcrumbs';
import { driveTypeAlbum } from '../../core/drive-type-album';
import { useDriveDetailNavigation } from '../../drive-detail-navigation';
import { DriveCreateContextMenu } from '../../drive-redesign-create-menu';
import { DriveBreadcrumbs } from '../drive-breadcrumbs';
import { DriveLoading } from '../drive-workspace';
import { landingItemMenu } from '../shared/drive-landing-menus';
import { UploadsSearchResults } from '../shared/uploads-search-results';
import {
  useDriveCategoryCards,
  useDriveRootFolders,
} from '../shared/use-drive-category-cards';
import { useDriveDisplayItems } from '../shared/use-drive-display-items';
import { useStartNewFolder } from '../shared/use-start-new-folder';
import { DriveRedesignGrid } from './drive-redesign-grid';
import { DriveRedesignHeader } from './drive-redesign-header';
import { DriveRedesignList } from './drive-redesign-list';
import { DriveRedesignMedia, TypeAlbumFrame } from './drive-redesign-media';
import { DriveRedesignSideEmpty } from './drive-redesign-side-empty';
import { DriveRedesignSidebar } from './drive-redesign-sidebar';
import { DriveRedesignStarred } from './drive-redesign-starred';
import { DriveRedesignTrash } from './drive-redesign-trash';

/**
 * Desktop Drive Redesign workspace: pairs the redesigned navigation sidebar,
 * single-row drop-target breadcrumb header, and List/Grid/Starred/Trash
 * views.
 */
export function DriveRedesignWorkspace(props: { tour?: JSX.Element }) {
  const { state, sidebar, actions } = useDriveView();
  const { preferences, host } = useDriveRedesign();
  const navigation = useDriveDetailNavigation();
  const display = useDriveDisplayItems();
  const startNewFolderHere = useStartNewFolder(display.clientsRootId);
  const categoryCards = useDriveCategoryCards();
  const rootFolders = useDriveRootFolders();

  const breadcrumbs = createMemo(() =>
    navigation.showsLocation()
      ? driveLocationBreadcrumbs(state.value().location, sidebar.folders())
      : []
  );

  const location = () => state.value().location;
  const frameAlbum = () =>
    assetsSideView() ? undefined : driveTypeAlbum(state.value());
  const emptySideView = () => {
    const view = assetsSideView();
    return view &&
      view !== 'sounds' &&
      view !== 'media' &&
      view !== 'quewd-folder'
      ? view
      : undefined;
  };

  const isTrash = () => {
    const loc = location();
    return loc.kind === 'tab' && loc.tab === 'trash';
  };

  const isStarred = () => {
    const loc = location();
    return loc.kind === 'tab' && loc.tab === 'starred';
  };

  // Typed words search the whole library, wherever Assets is, except in
  // Trash and Starred, which search their own lists.
  const searchingLibrary = () =>
    !isTrash() &&
    !isStarred() &&
    searchSubmitted() &&
    searchesLibrary(state.value().search);

  const startInlineFolder = () => {
    // An imported folder on screen takes the new folder itself.
    const imported = quewdFolderOpen() ? quewdFolderId() : undefined;
    if (imported) {
      startNewFolder(imported);
      return;
    }
    if (isTrash() || isStarred()) {
      state.selectTab('owned');
    }
    // The category cards have no row to hold the name field, so the typed
    // name would fall through to global shortcuts: open the Projects list.
    // A passing change, so it adds no history step of its own.
    if (display.showRootCategories())
      state.setRootView('projects', { replace: true });
    startNewFolderHere({
      parentId: state.projectId() ?? null,
      surface: preferences.viewMode(),
    });
  };

  return (
    <DriveBreadcrumbs entries={breadcrumbs()}>
      <SplitPanel.Root>
        <SplitPanel.Body>
          <ViewShell.Root
            contentLayout="collection"
            asidePreferenceKey="documents"
            resizable
            aside={{ preserveDuringResize: false }}
            main={{ preferredWidth: 680 }}
          >
            <ViewShell.Aside>
              <DriveRedesignSidebar onStartInlineFolder={startInlineFolder} />
            </ViewShell.Aside>

            <CollectionPanes
              hasDetail={Boolean(
                navigation.active() || navigation.activeCallId()
              )}
              list={
                <div class="flex size-full min-h-0 min-w-0 flex-col overflow-hidden">
                  <DriveRedesignHeader
                    onStartInlineFolder={startInlineFolder}
                  />
                  {props.tour}
                  <ViewShell.Content>
                    <div class="flex size-full min-h-0 min-w-0 flex-row overflow-hidden">
                      <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                        <Suspense fallback={<DriveLoading />}>
                          <FolderDropZone
                            folderId={state.projectId()}
                            onMove={host.moveEntitiesWithUndo}
                          >
                            <DriveFileDropzone onDrop={actions.dropFiles}>
                              <DriveCreateContextMenu
                                disabled={isTrash() || isStarred()}
                                onStartInlineFolder={startInlineFolder}
                              >
                                <TypeAlbumFrame album={frameAlbum()}>
                                  <Switch>
                                    <Match when={soundsOpen()}>
                                      <QuewdSounds />
                                    </Match>
                                    <Match when={searchingLibrary()}>
                                      <QuewdSearchView
                                        query={state.value().search}
                                        onLeave={() => state.setSearch('')}
                                        uploads={
                                          <UploadsSearchResults
                                            onLeave={() => state.setSearch('')}
                                          />
                                        }
                                      />
                                    </Match>
                                    <Match when={mediaOpen()}>
                                      <DriveRedesignMedia />
                                    </Match>
                                    <Match when={quewdFolderOpen()}>
                                      <QuewdFolderView
                                        mode={preferences.viewMode()}
                                      />
                                    </Match>
                                    <Match when={emptySideView()}>
                                      {(view) => (
                                        <DriveRedesignSideEmpty view={view()} />
                                      )}
                                    </Match>
                                    <Match when={isTrash()}>
                                      <DriveRedesignTrash />
                                    </Match>
                                    <Match when={isStarred()}>
                                      <DriveRedesignStarred />
                                    </Match>
                                    <Match when={display.showRootCategories()}>
                                      <DriveCategoryCards
                                        cards={categoryCards()}
                                        folders={rootFolders()}
                                        mode={preferences.viewMode()}
                                        itemMenu={landingItemMenu}
                                      />
                                    </Match>
                                    <Match
                                      when={preferences.viewMode() === 'grid'}
                                    >
                                      <DriveRedesignGrid
                                        onStartInlineFolder={startInlineFolder}
                                      />
                                    </Match>
                                    <Match when={true}>
                                      <DriveRedesignList
                                        onStartInlineFolder={startInlineFolder}
                                      />
                                    </Match>
                                  </Switch>
                                </TypeAlbumFrame>
                              </DriveCreateContextMenu>
                            </DriveFileDropzone>
                          </FolderDropZone>
                        </Suspense>
                      </div>
                    </div>
                  </ViewShell.Content>
                </div>
              }
            >
              <Suspense fallback={<DriveLoading />}>
                <SplitRouter.Outlet />
              </Suspense>
            </CollectionPanes>
          </ViewShell.Root>
        </SplitPanel.Body>
      </SplitPanel.Root>
    </DriveBreadcrumbs>
  );
}
