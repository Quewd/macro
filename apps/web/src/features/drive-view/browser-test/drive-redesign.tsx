import { startNewFolder } from '@app/features/quewd-data/imported-edit-ui';
import { GlobalAppStateProvider } from '@components/app/GlobalAppState';
import type { BlockOrchestrator } from '@core/orchestrator';
import type { NotificationSource } from '@notifications';
import { MutationUndoProvider } from '@queries/undo';
import { UploadsSearchResults } from '../views/shared/uploads-search-results';
import '@fontsource-variable/inter';
import '@app/index.css';

import { searchSubmitted } from '@app/features/quewd-data/assets-search-state';
import { replaceQuewdDrive } from '@app/features/quewd-data/drive-api';
import { QuewdFolderView } from '@app/features/quewd-data/imported-files';
import {
  QuewdSearchView,
  searchesLibrary,
} from '@app/features/quewd-data/imported-search';
import type { QuewdItem } from '@app/features/quewd-data/model';
import { QuewdFileViewer } from '@app/features/quewd-data/QuewdFileViewer';
import { QuewdSounds } from '@app/features/quewd-data/QuewdSounds';
import {
  assetsSideView,
  mediaOpen,
  openQuewdFolder,
  quewdFolderId,
  quewdFolderOpen,
  soundsOpen,
} from '@app/features/quewd-data/sounds-open';
import { ToastRegion } from '@core/component/Toast/ToastRegion';
import { assetsTreeFixture } from './assets-tree-fixture';
import { quewdDriveFake } from './quewd-drive-fake';

/** Imported media for the thumbnail proofs; `big` adds a 74,000-file library. */
function importedMediaFixture(mode: string | null): QuewdItem[] {
  const file = (
    quewdId: string,
    name: string,
    type: string,
    size: number,
    folderId?: string
  ): QuewdItem => ({
    quewdId,
    kind: 'file',
    metadata: { name, type, size, ...(folderId ? { folderId } : {}) },
  });
  const small = [
    file('qm1', 'Beach.png', 'image', 5000, 'q4'),
    file('qm2', 'Teaser.mp4', 'video', 5_000_000, 'q4'),
    file('qm3', 'Huge.png', 'image', 9 * 1024 * 1024, 'q4'),
    file('qm4', 'refused-Locked.jpg', 'image', 5000, 'q4'),
    file('qm5', 'Song.wav', 'audio', 5000, 'q4'),
    file('qm6', 'Notes.txt', 'document', 500, 'q4'),
  ];
  if (mode !== 'big') return small;
  const kinds = ['jpg', 'mp4', 'wav', 'txt'] as const;
  const big: QuewdItem[] = [];
  for (let i = 0; i < 74_000; i++) {
    const ext = kinds[i % 4] as (typeof kinds)[number];
    const type = ext === 'jpg' ? 'image' : ext === 'mp4' ? 'video' : 'document';
    big.push(
      file(
        `big${i}`,
        `IMG_${String(i).padStart(5, '0')}.${ext}`,
        type,
        4000,
        i < 50_000 ? 'q3' : undefined
      )
    );
  }
  return [...small, ...big];
}

const fixtureEmptySideView = () => {
  const view = assetsSideView();
  return view &&
    view !== 'sounds' &&
    view !== 'media' &&
    view !== 'quewd-folder'
    ? view
    : undefined;
};

import { CollectionPanes, ViewShell } from '@app/components/view-shell';
import { CreateContextProvider } from '@app/features/command/context/create-context';
import { MobileSettingsProvider } from '@app/features/settings/context/mobile-settings';
import { AnalyticsContextProvider } from '@app/lib/analytics/analytics-context';
import { PosthogProvider } from '@app/lib/analytics/posthog';
import {
  createMemoryHistory,
  createMemoryPaneStore,
  createSplitRouter,
  SplitRouter,
} from '@app/lib/split-router';
import { createTestPolicy } from '@app/lib/split-router/tests/fixtures';
import {
  appRoute,
  driveRootDocumentRoute,
  driveSplitRoute,
  legacyContentRoute,
} from '@app/routes/routes';
import { setGlobalSplitManager } from '@app/signal/splitLayout';
import { SidePanel } from '@components/app/sidebar-next/side-panel';
import { SidebarPrefsProvider } from '@components/app/sidebar-next/use-sidebar-prefs';
import {
  SplitPanelContext,
  type SplitPanelContextType,
} from '@components/app/split-layout/context';
import type { SplitManager } from '@components/app/split-layout/layoutManager';
import { ChannelDirectoryProvider } from '@core/context/channels';
import { EmailLinksContextProvider } from '@core/context/emailLinks';
import { UserContextProvider } from '@core/context/user';
import {
  attachGlobalDOMScope,
  useHotKeyRoot,
  useHotkeyDOMScope,
} from '@core/hotkey/hotkeys';
import {
  type EntityData,
  type KnownFolder,
  KnownFoldersProvider,
} from '@entity';
import { TagSetsProvider } from '@property/tags/tag-sets-context';
import { staticChannelDirectory } from '@queries/channel/directory';
import type { TagSetResponse } from '@service-properties/generated/schemas/tagSetResponse';
import type { Favorite } from '@service-storage/generated/schemas/favorite';
import { MemoryRouter, Route } from '@solidjs/router';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { DragDropProvider, DragDropSensors } from '@thisbeyond/solid-dnd';
import { ImperativeDialogHost } from '@ui';
import { startOfDay } from 'date-fns';
import {
  type Accessor,
  createMemo,
  createSignal,
  For,
  Match,
  on,
  onCleanup,
  Show,
  Suspense,
  Switch,
} from 'solid-js';
import { render } from 'solid-js/web';
import { DriveCategoryCards } from '../components/redesign/drive-category-cards';
import { type DriveHostActions, DriveProvider } from '../context/drive-context';
import {
  type DriveRedesignHostActions,
  DriveRedesignProvider,
  useDriveRedesign,
} from '../context/drive-redesign-context';
import type {
  DriveFolderMetadata,
  DriveListItem,
  DriveListSource,
  DriveSharedSection,
  DriveSidebarSource,
} from '../context/drive-source';
import {
  isDriveModifiedPreset,
  matchesDateRange,
  modifiedPresetRange,
  resolveCreatorOptionIds,
} from '../core/drive-filters';
import { OPTIMISTIC_FOLDER_ID_PREFIX } from '../core/drive-optimistic-folders';
import {
  DRIVE_SHARE_SOURCE_FACET_ID,
  type DriveShareProvenance,
  driveShareProvenanceKey,
  driveShareScopeFromFacet,
} from '../core/drive-share-provenance';
import type { DriveTrashItem } from '../core/drive-trash';
import { driveTypeAlbum } from '../core/drive-type-album';
import { driveLocationKey } from '../core/location-label';
import type { DriveState } from '../core/types';
import {
  DriveCreateContextMenu,
  DriveRedesignCreateMenu,
} from '../drive-redesign-create-menu';
import { DRIVE_FACETS } from '../filters/drive-facets';
import { createDriveActiveSelection } from '../primitives/drive-browse-state';
import { createDriveInlineEdit } from '../primitives/drive-inline-edit';
import { createDriveList } from '../primitives/drive-list';
import { createDriveState } from '../primitives/drive-state';
import { createDriveUndoManager } from '../primitives/drive-undo';
import { createDriveViewPreferences } from '../primitives/drive-view-preferences';
import { createTrashMenuRegistry } from '../primitives/trash-menu';
import type { DriveTrashSource } from '../queries/drive-trash';
import { DriveRedesignMobileWorkspace } from '../views/mobile/drive-redesign-mobile';
import { DriveRedesignGrid } from '../views/redesign/drive-redesign-grid';
import { DriveRedesignHeader } from '../views/redesign/drive-redesign-header';
import { DriveRedesignList } from '../views/redesign/drive-redesign-list';
import {
  DriveRedesignMedia,
  TypeAlbumFrame,
} from '../views/redesign/drive-redesign-media';
import { DriveRedesignSideEmpty } from '../views/redesign/drive-redesign-side-empty';
import {
  DriveRedesignSidebar,
  DriveRedesignSidebarContent,
  DriveSidebarFooter,
} from '../views/redesign/drive-redesign-sidebar';
import { DriveRedesignStarred } from '../views/redesign/drive-redesign-starred';
import { DriveRedesignTrash } from '../views/redesign/drive-redesign-trash';
import { landingItemMenu } from '../views/shared/drive-landing-menus';
import { useDriveCategoryCards } from '../views/shared/use-drive-category-cards';
import { folderToProjectEntity } from '../views/shared/use-drive-display-items';

const params = new URLSearchParams(location.search);
const isMobileFixture = params.get('mobile') === '1';
// The app's own sidebar instead of the stand-in navigation.
const realSidebar = params.has('sidebar');
// The window's own side panel, with its Assets row over the folders.
const realPanel = params.has('panel');
// The panel's rows ask the layout which page shows: here, always Assets.
if (realPanel)
  setGlobalSplitManager({
    splits: () => [],
    activeSplit: () => ({
      id: 'fixture',
      content: () => ({ type: 'component', id: 'documents' }),
    }),
    returnFocus: () => undefined,
    listReturns: { returnToList: () => false },
    preloadContent: () => undefined,
    // A page opened from the panel (All clients) is named on the body.
    openWithSplit: (content: { id?: string }) => {
      document.body.dataset.openedSplit = content.id ?? '';
      return { status: 'unavailable' };
    },
  } as unknown as SplitManager);
// A made-up library as large as the real one: 25,000 folders, 115,000 files.
const ASSETS_TREE =
  params.get('quewd') === 'tree'
    ? assetsTreeFixture(Number(params.get('loose') ?? 220))
    : undefined;
// Thirty more root folders, documents, shared documents, trashed files and
// favorites, so My Drive, Recent, Shared with me, Starred, Trash and the
// sidebar outgrow a phone screen.
const MANY_ITEMS = params.has('many');
const MANY_COUNT = 30;
const manyIndexes = () =>
  MANY_ITEMS ? Array.from({ length: MANY_COUNT }, (_, index) => index + 1) : [];
const padded = (n: number) => String(n).padStart(2, '0');
declare global {
  interface Window {
    /**
     * Fails the next inline rename or folder create, as a refused write does;
     * `'held'` fails it only once `releaseDriveInlineCommit` is called.
     */
    failNextDriveInlineCommit?: boolean | 'held';
    /** Holds the next inline folder create until `releaseDriveInlineCommit`. */
    holdNextDriveInlineCreate?: boolean;
    releaseDriveInlineCommit?: () => void;
    /**
     * Holds every rename, saved or not, until its release in
     * `driveRenameReleases` (in the order the renames started) is called.
     */
    holdDriveRenames?: boolean;
    driveRenameReleases?: Array<() => void>;
  }
}
const holdRename = async () => {
  if (!window.holdDriveRenames) return;
  await new Promise<void>((resolve) => {
    window.driveRenameReleases = [
      ...(window.driveRenameReleases ?? []),
      resolve,
    ];
  });
};
const shouldFailInlineCommit = async () => {
  const fail = window.failNextDriveInlineCommit;
  if (fail === undefined || fail === false) return false;
  window.failNextDriveInlineCommit = false;
  if (fail === 'held')
    await new Promise<void>((resolve) => {
      window.releaseDriveInlineCommit = resolve;
    });
  return true;
};
const holdInlineCreate = async () => {
  if (!window.holdNextDriveInlineCreate) return;
  window.holdNextDriveInlineCreate = false;
  await new Promise<void>((resolve) => {
    window.releaseDriveInlineCommit = resolve;
  });
};
if (isMobileFixture) {
  document.documentElement.dataset.touchDevice = 'true';
  document.documentElement.dataset.platform = 'ios';
}
if (params.get('theme') === 'dark') {
  document.documentElement.setAttribute('data-theme-light', 'false');
  document.documentElement.style.colorScheme = 'dark';
} else {
  document.documentElement.setAttribute('data-theme-light', 'true');
  document.documentElement.style.colorScheme = 'light';
}

const ALICE_ID = 'user-alice';
const BOB_ID = 'user-bob';

const NOW = new Date();
const minsAgo = (m: number) =>
  new Date(NOW.getTime() - m * 60_000).toISOString();

const SEEDED_FOLDERS: DriveFolderMetadata[] = [
  {
    id: 'folder-product',
    name: 'Product',
    parentId: null,
    userId: ALICE_ID,
    createdAt: minsAgo(240),
    updatedAt: minsAgo(15),
  },
  {
    id: 'folder-specs',
    name: 'Specs',
    parentId: 'folder-product',
    userId: ALICE_ID,
    createdAt: minsAgo(200),
    updatedAt: minsAgo(12),
  },
  {
    id: 'folder-q3',
    name: 'Q3 Launch',
    parentId: 'folder-specs',
    userId: ALICE_ID,
    createdAt: minsAgo(180),
    updatedAt: minsAgo(10),
  },
  {
    id: 'folder-design',
    name: 'Design Assets',
    parentId: 'folder-product',
    userId: ALICE_ID,
    createdAt: minsAgo(190),
    updatedAt: minsAgo(20),
  },
  {
    id: 'folder-engineering',
    name: 'Engineering',
    parentId: null,
    userId: ALICE_ID,
    createdAt: minsAgo(300),
    updatedAt: minsAgo(30),
  },
  {
    id: 'folder-archive',
    name: 'Quarterly Archive',
    parentId: null,
    userId: ALICE_ID,
    createdAt: minsAgo(500),
    updatedAt: minsAgo(45),
  },
  {
    id: 'folder-empty',
    name: 'New Initiatives',
    parentId: null,
    userId: ALICE_ID,
    createdAt: minsAgo(50),
    updatedAt: minsAgo(50),
  },
  {
    id: 'folder-partner',
    name: 'Partner Portal',
    parentId: null,
    userId: BOB_ID,
    createdAt: minsAgo(120),
    updatedAt: minsAgo(25),
  },
];

/**
 * `?clients` adds a Clients category with two client folders; `?clients=empty`
 * adds it with nothing inside, as the move from quewd.com left it.
 */
const CLIENT_FOLDERS: DriveFolderMetadata[] = params.has('clients')
  ? [
      { id: 'folder-clients', name: 'Clients', parentId: null },
      ...(params.get('clients') === 'empty'
        ? []
        : [
            {
              id: 'folder-client-a',
              name: 'acmeads',
              parentId: 'folder-clients',
            },
            {
              id: 'folder-client-b',
              name: 'bobsmith',
              parentId: 'folder-clients',
            },
          ]),
    ].map((folder) => ({
      ...folder,
      userId: ALICE_ID,
      createdAt: minsAgo(400),
      updatedAt: minsAgo(60),
    }))
  : [];

const INITIAL_FOLDERS: DriveFolderMetadata[] = [
  ...SEEDED_FOLDERS,
  ...CLIENT_FOLDERS,
  ...manyIndexes().map((i) => ({
    id: `folder-many-${i}`,
    name: `Client Folder ${padded(i)}`,
    parentId: null,
    userId: ALICE_ID,
    createdAt: minsAgo(700 + i),
    updatedAt: minsAgo(300 + i),
  })),
];

const LONG_FILENAME =
  'Quarterly Executive Business Review — Enterprise Expansion & Platform Architecture Notes (Final v4.2 Revised Edition).md';

// One tag far longer than a menu row, to hold the Tags menu to its width.
const FIXTURE_TAG_SETS = [
  {
    scope: 'user',
    definition: { id: 'tags-definition' },
    options: [
      {
        id: 'tag-launch',
        propertyDefinitionId: 'tags-definition',
        displayOrder: 0,
        color: '#3b82f6',
        value: { type: 'string', value: 'Launch' },
      },
      {
        id: 'tag-long',
        propertyDefinitionId: 'tags-definition',
        displayOrder: 1,
        color: '#22c55e',
        value: {
          type: 'string',
          value:
            'Quarterly planning follow-ups for the platform and infrastructure working group',
        },
      },
    ],
  },
] as TagSetResponse[];

function makeInitialDocs(): EntityData[] {
  const docs: EntityData[] = [
    {
      type: 'document',
      id: 'doc-plan',
      name: 'Q3 Operating Plan.md',
      fileType: 'md',
      ownerId: ALICE_ID,
      updatedAt: minsAgo(5),
      createdAt: minsAgo(60),
    },
    {
      type: 'document',
      id: 'doc-long',
      name: LONG_FILENAME,
      fileType: 'md',
      ownerId: ALICE_ID,
      updatedAt: minsAgo(8),
      createdAt: minsAgo(65),
    },
    {
      type: 'document',
      id: 'doc-handbook',
      name: 'Employee Handbook.pdf',
      fileType: 'pdf',
      ownerId: ALICE_ID,
      updatedAt: minsAgo(14),
      createdAt: minsAgo(120),
    },
    {
      type: 'document',
      id: 'doc-q3-spec',
      name: 'Launch Readiness Checklist.md',
      fileType: 'md',
      ownerId: ALICE_ID,
      projectId: 'folder-q3',
      updatedAt: minsAgo(6),
      createdAt: minsAgo(80),
    },
    {
      type: 'document',
      id: 'doc-design-hero',
      name: 'Brand Hero Mockup.png',
      fileType: 'png',
      ownerId: ALICE_ID,
      projectId: 'folder-design',
      updatedAt: minsAgo(18),
      createdAt: minsAgo(90),
    },
    {
      type: 'document',
      id: 'doc-thumb-photo',
      name: 'Sample Photo.png',
      fileType: 'png',
      ownerId: ALICE_ID,
      updatedAt: minsAgo(2),
      createdAt: minsAgo(3),
    },
    {
      type: 'document',
      id: 'doc-thumb-clip',
      name: 'Sample Clip.mp4',
      fileType: 'mp4',
      ownerId: ALICE_ID,
      updatedAt: minsAgo(1),
      createdAt: minsAgo(3),
    },
    {
      type: 'document',
      id: 'doc-media-audio',
      name: 'Voiceover Take 3.mp3',
      fileType: 'mp3',
      ownerId: ALICE_ID,
      updatedAt: minsAgo(20),
      createdAt: minsAgo(91),
    },
    {
      type: 'document',
      id: 'doc-media-audio-upper',
      name: 'Room Tone.WAV',
      fileType: 'WAV',
      ownerId: ALICE_ID,
      updatedAt: minsAgo(21),
      createdAt: minsAgo(92),
    },
    {
      type: 'document',
      id: 'doc-media-text',
      name: 'Interview Transcript.txt',
      fileType: 'txt',
      ownerId: ALICE_ID,
      updatedAt: minsAgo(22),
      createdAt: minsAgo(93),
    },
    {
      type: 'document',
      id: 'doc-shared-direct',
      name: 'Board Review Memo.md',
      fileType: 'md',
      ownerId: BOB_ID,
      updatedAt: minsAgo(4),
      createdAt: minsAgo(70),
    },
    {
      type: 'document',
      id: 'doc-shared-dm',
      name: '1:1 Feedback Notes.md',
      fileType: 'md',
      ownerId: BOB_ID,
      updatedAt: minsAgo(9),
      createdAt: minsAgo(95),
    },
    {
      type: 'document',
      id: 'doc-shared-channel',
      name: 'API Migration Plan.md',
      fileType: 'md',
      ownerId: BOB_ID,
      updatedAt: minsAgo(16),
      createdAt: minsAgo(110),
    },
    {
      type: 'document',
      id: 'doc-shared-sla',
      name: 'Partner SLA Terms.pdf',
      fileType: 'pdf',
      ownerId: BOB_ID,
      projectId: 'folder-partner',
      updatedAt: minsAgo(22),
      createdAt: minsAgo(140),
    },
    {
      type: 'document',
      id: 'doc-agent-summary',
      name: 'Daily Research Digest.md',
      fileType: 'md',
      ownerId: 'macro|research-agent@seed.macro.local',
      updatedAt: minsAgo(3),
      createdAt: minsAgo(30),
    },
  ];

  // 40 archive documents inside Quarterly Archive to test large folder handling.
  for (let i = 1; i <= 40; i += 1) {
    docs.push({
      type: 'document',
      id: `doc-archive-${i}`,
      name: `Weekly Metrics Report #${String(i).padStart(2, '0')}`,
      fileType: 'md',
      ownerId: ALICE_ID,
      projectId: 'folder-archive',
      updatedAt: minsAgo(60 + i),
      createdAt: minsAgo(600 + i),
    });
  }

  for (const i of manyIndexes()) {
    docs.push(
      {
        type: 'document',
        id: `doc-many-${i}`,
        name: `Planning Notes #${padded(i)}`,
        fileType: 'md',
        ownerId: ALICE_ID,
        updatedAt: minsAgo(100 + i),
        createdAt: minsAgo(800 + i),
      },
      {
        type: 'document',
        id: `doc-shared-many-${i}`,
        name: `Partner Brief #${padded(i)}`,
        fileType: 'md',
        ownerId: BOB_ID,
        updatedAt: minsAgo(200 + i),
        createdAt: minsAgo(900 + i),
      }
    );
  }

  return docs;
}

/** Renders the Assets category landing using the real hook (under providers). */
function FixtureRootCategories() {
  const cards = useDriveCategoryCards();
  const { preferences } = useDriveRedesign();
  return (
    <DriveCategoryCards
      cards={cards()}
      mode={preferences.viewMode()}
      itemMenu={landingItemMenu}
    />
  );
}

function DriveRedesignFixture() {
  useHotKeyRoot();
  const [attachSplit, scopeId] = useHotkeyDOMScope('drive-fixture-split');
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, enabled: false } },
  });
  // The real sidebar's cards read loaded queries: nothing dismissed, and a
  // linked Quewd library only with ?quewd.
  queryClient.setQueryData(['promptDismissals'], { dismissed: [] });
  const quewdFolder = (
    quewdId: string,
    name: string,
    path: string
  ): QuewdItem => ({ quewdId, kind: 'folder', metadata: { name, path } });
  queryClient.setQueryData(
    ['quewd', 'items', 'folder'],
    ASSETS_TREE
      ? ASSETS_TREE.folders
      : params.has('quewd')
        ? [
            quewdFolder('q1', 'Brand Films', 'Brand Films'),
            quewdFolder('q2', 'Clients', 'Clients'),
            quewdFolder('q3', 'shipforce', 'Clients/shipforce'),
            quewdFolder('q4', 'Edits', 'Clients/shipforce/Edits'),
            // Same name as a V2 client folder (?clients): both must show.
            quewdFolder('q5', 'acmeads', 'Clients/acmeads'),
            quewdFolder('q6', 'Quewd', 'Quewd'),
            // Same name as a V2 project folder: both must show.
            quewdFolder('q7', 'Product', 'Product'),
          ]
        : []
  );
  replaceQuewdDrive(
    quewdDriveFake(() => ({
      folders: queryClient.getQueryData(['quewd', 'items', 'folder']) ?? [],
      files: queryClient.getQueryData(['quewd', 'items', 'file']) ?? [],
    }))
  );
  // ?slowfiles leaves the file list to the network, so a test can delay it.
  if (!params.has('slowfiles')) {
    queryClient.setQueryData(
      ['quewd', 'items', 'file'],
      ASSETS_TREE
        ? ASSETS_TREE.files
        : params.has('quewd')
          ? [
              {
                quewdId: 'qf1',
                kind: 'file',
                metadata: {
                  name: 'cut.mp4',
                  type: 'video',
                  size: 5,
                  folderId: 'q4',
                },
              },
              {
                quewdId: 'qf3',
                kind: 'file',
                metadata: { name: 'no-folder.mp4', type: 'video', size: 2 },
              },
              {
                quewdId: 'qf4',
                kind: 'file',
                metadata: {
                  name: 'unlisted-folder.mp4',
                  type: 'video',
                  size: 2,
                  folderId: 'not-listed',
                },
              },
              {
                quewdId: 'qf2',
                kind: 'file',
                metadata: {
                  name: 'notes.pdf',
                  type: 'document',
                  size: 3,
                  folderId: 'q2',
                },
              },
              ...importedMediaFixture(params.get('quewd')),
            ]
          : []
    );
  }
  const router = createSplitRouter({
    routes: {
      definitions: [
        {
          ...appRoute,
          children: [
            { ...driveSplitRoute, children: [driveRootDocumentRoute] },
            legacyContentRoute,
          ],
        },
      ],
      defaultRoute: () => ({
        matches: [
          { id: 'app', params: {} },
          { id: 'drive', params: {} },
        ],
      }),
    },
    history: createMemoryHistory('/drive'),
    paneStore: createMemoryPaneStore(),
    policy: createTestPolicy().policy,
  });
  onCleanup(() => router.dispose());

  const [folders, setFolders] = createSignal<DriveFolderMetadata[]>([
    ...INITIAL_FOLDERS,
  ]);
  const [docs, setDocs] = createSignal<EntityData[]>(makeInitialDocs());
  const [trashed, setTrashed] = createSignal<DriveTrashItem[]>([
    {
      id: 'trash-old-draft',
      itemType: 'document',
      name: 'Deprecated Onboarding Draft.md',
      fileType: 'md',
      deletedAt: minsAgo(12),
      updatedAt: minsAgo(20),
      ownerId: ALICE_ID,
      parentFolderId: 'folder-product',
    },
    ...manyIndexes().map(
      (i): DriveTrashItem => ({
        id: `trash-many-${i}`,
        itemType: 'document',
        name: `Old Draft #${padded(i)}.md`,
        fileType: 'md',
        deletedAt: minsAgo(20 + i),
        updatedAt: minsAgo(40 + i),
        ownerId: ALICE_ID,
        parentFolderId: null,
      })
    ),
  ]);
  const [favorites, setFavorites] = createSignal<Favorite[]>([
    {
      entityId: 'doc-plan',
      entityType: 'document',
      fileType: 'md',
      sortOrder: 0,
      createdAt: minsAgo(10),
    },
    ...manyIndexes().map(
      (i): Favorite => ({
        entityId: `doc-archive-${i}`,
        entityType: 'document',
        fileType: 'md',
        sortOrder: i,
        createdAt: minsAgo(10 + i),
      })
    ),
  ]);
  const [openedLog, setOpenedLog] = createSignal<string[]>([]);

  const [rawState, setRawState] = createSignal<DriveState>({
    location: { kind: 'tab', tab: 'owned' },
    scope: 'default',
    sort: 'updated_at',
    search: '',
    facets: {},
    // `?closed`: as the app opens, with Favorites and Projects closed.
    rootOpen: !new URLSearchParams(location.search).has('closed'),
    favoritesOpen: !new URLSearchParams(location.search).has('closed'),
    databasesOpen: true,
    rootView: 'categories',
    expandedFolderIds: [],
  });

  const AGENT_ID = 'macro|research-agent@seed.macro.local';
  const [askAiCalls, setAskAiCalls] = createSignal(0);

  const matchesFilters = (
    entity: EntityData,
    term: string,
    facets: DriveState['facets']
  ): boolean => {
    if (term && !entity.name.toLocaleLowerCase().includes(term)) return false;
    const typeFilter = facets.type ?? [];
    if (typeFilter.length > 0) {
      if (entity.type !== 'document') return false;
      // The real Type facet predicates, so the fixture filters like the app.
      const typeFacet = DRIVE_FACETS.find((facet) => facet.id === 'type');
      const typeOptions =
        typeFacet && typeof typeFacet.options !== 'function'
          ? typeFacet.options
          : [];
      const matchedType = typeOptions.some(
        (option) =>
          typeFilter.includes(option.id) &&
          option.predicate?.(entity, {} as never)
      );
      if (!matchedType) return false;
    }
    const creatorFilter = facets['created-by'] ?? [];
    if (creatorFilter.length > 0) {
      const allowed = new Set(
        creatorFilter.flatMap((id) =>
          resolveCreatorOptionIds(id, {
            userId: ALICE_ID,
            myAgentIds: [AGENT_ID],
            teamAgentIds: [AGENT_ID],
          })
        )
      );
      if (
        !('ownerId' in entity) ||
        !entity.ownerId ||
        !allowed.has(entity.ownerId)
      ) {
        return false;
      }
    }
    const modifiedFilter = (facets.modified ?? []).filter(
      isDriveModifiedPreset
    );
    if (modifiedFilter.length > 0) {
      const matchedModified = modifiedFilter.some((preset) =>
        matchesDateRange(
          'updatedAt' in entity ? entity.updatedAt : undefined,
          modifiedPresetRange(preset)
        )
      );
      if (!matchedModified) return false;
    }
    return true;
  };

  const candidatesForLocation = (
    location: DriveState['location'],
    hasTypeFilter: boolean,
    hasCreatorFilter: boolean,
    scope: DriveState['scope']
  ): EntityData[] => {
    if (location.kind === 'folder' && location.id) {
      const childFolders = hasTypeFilter
        ? []
        : folders()
            .filter((folder) => folder.parentId === location.id)
            .map(folderToProjectEntity);
      const childDocs = docs().filter(
        (doc) => 'projectId' in doc && doc.projectId === location.id
      );
      return [...childFolders, ...childDocs];
    }
    if (location.kind !== 'tab') return [];
    if (location.tab === 'shared') {
      return docs().filter(
        (doc) => 'ownerId' in doc && doc.ownerId !== ALICE_ID
      );
    }
    if (location.tab === 'owned') {
      // `all` lists every owner's files, as Soup's My Drive does.
      return hasCreatorFilter || scope === 'all'
        ? docs()
        : docs().filter((doc) => 'ownerId' in doc && doc.ownerId === ALICE_ID);
    }
    if (location.tab === 'recent')
      return docs().slice(0, MANY_ITEMS ? 8 + MANY_COUNT : 8);
    return [];
  };

  const buildItemsFor = (
    location: DriveState['location'],
    search: string,
    facets: DriveState['facets'],
    scope: DriveState['scope']
  ): DriveListItem[] => {
    const term = search.trim().toLocaleLowerCase();
    const typeFilter = facets.type ?? [];
    const creatorFilter = facets['created-by'] ?? [];
    return candidatesForLocation(
      location,
      typeFilter.length > 0,
      creatorFilter.length > 0,
      scope
    )
      .filter((entity) => matchesFilters(entity, term, facets))
      .map((entity) => ({ kind: 'entity' as const, id: entity.id, entity }));
  };

  // Shared with me (All) reads one paged query per section, as the data
  // source does: Shared directly lists one row a page, Team & Channels the
  // rest at once. `?sharedFail` fails Shared directly's first read until its
  // Try again.
  const readsSharedSections = () => {
    const current = rawState();
    return (
      current.location.kind === 'tab' &&
      current.location.tab === 'shared' &&
      driveShareScopeFromFacet(current.facets[DRIVE_SHARE_SOURCE_FACET_ID]) ===
        'all' &&
      !current.search.trim()
    );
  };
  const DIRECT_SECTION_IDS = ['doc-shared-direct', 'doc-shared-dm'];
  const [directPages, setDirectPages] = createSignal(1);
  const directListed = () => DIRECT_SECTION_IDS.slice(0, directPages());
  const [directFailed, setDirectFailed] = createSignal(
    params.has('sharedFail')
  );
  const sharedSections: readonly DriveSharedSection[] = [
    {
      scope: 'direct',
      has: (id) => !directFailed() && directListed().includes(id),
      hasMore: () =>
        !directFailed() && directPages() < DIRECT_SECTION_IDS.length,
      isLoading: () => false,
      isLoadingMore: () => false,
      failed: directFailed,
      loadMore: async () => {
        if (directFailed()) setDirectFailed(false);
        else setDirectPages((pages) => pages + 1);
      },
    },
    {
      scope: 'team_or_channel',
      has: (id) => !DIRECT_SECTION_IDS.includes(id),
      hasMore: () => false,
      isLoading: () => false,
      isLoadingMore: () => false,
      failed: () => false,
      loadMore: async () => {},
    },
  ];

  const mainItems = createMemo(() => {
    // ?noowned: a library that is all imported, with no owned files.
    if (params.has('noowned')) return [];
    const items = buildItemsFor(
      rawState().location,
      rawState().search,
      rawState().facets,
      rawState().scope
    );
    if (!readsSharedSections()) return items;
    return items.filter(
      (item) =>
        !DIRECT_SECTION_IDS.includes(item.id) ||
        (!directFailed() && directListed().includes(item.id))
    );
  });

  // As the data source: the search box's suggestions search all of Assets
  // for the words still being typed, apart from the list.
  const [suggestText, setSuggestText] = createSignal('');
  const suggestItems = createMemo(() => {
    const term = suggestText().trim().toLocaleLowerCase();
    if (!term) return [];
    return docs().filter((doc) => doc.name.toLocaleLowerCase().includes(term));
  });

  const source: DriveListSource = {
    items: mainItems,
    suggest: { setText: setSuggestText, items: suggestItems },
    isLoading: () => false,
    isFetching: () => false,
    isLoadingMore: () => false,
    sharedSections: () => (readsSharedSections() ? sharedSections : undefined),
    // Sections page on their own, as in the data source.
    hasMore: () => false,
    hasData: () => true,
    error: () => undefined,
    featuredIds: () => [],
    deferInteractions: () => false,
    loadMore: async () => {},
    refresh: async () => {},
  };

  const createFolderContents = (
    folderId: Accessor<string | null>
  ): DriveListSource => {
    const items = createMemo(() => {
      const id = folderId();
      return buildItemsFor(
        id === null ? { kind: 'tab', tab: 'owned' } : { kind: 'folder', id },
        '',
        {},
        'default'
      );
    });
    return {
      items,
      isLoading: () => false,
      isFetching: () => false,
      isLoadingMore: () => false,
      hasMore: () => false,
      hasData: () => true,
      error: () => undefined,
      featuredIds: () => [],
      deferInteractions: () => false,
      loadMore: async () => {},
      refresh: async () => {},
    };
  };

  const list = createDriveList({
    source,
    onActivate: (row) => setOpenedLog((prev) => [...prev, row.entity.name]),
  });

  const state = createDriveState({
    state: rawState,
    setState: setRawState,
    folders,
    list,
    showList: () => {},
  });

  const sidebar: DriveSidebarSource = {
    folders,
    foldersLoading: () => false,
    foldersError: () => false,
    retryFolders: async () => {},
    favorites,
    databases: () => [],
    databasesError: () => false,
    retryDatabases: async () => {},
  };

  // Lets a browser test set a search, a second filter or open a folder directly.
  (
    window as unknown as { __openQuewdFolder: typeof openQuewdFolder }
  ).__openQuewdFolder = openQuewdFolder;
  (window as unknown as { __driveState: typeof state }).__driveState = state;
  const fixtureFrameAlbum = () =>
    assetsSideView() ? undefined : driveTypeAlbum(state.value());
  const preferences = createDriveViewPreferences();
  const locationKey = createMemo(() =>
    driveLocationKey(state.value().location)
  );
  const inlineEdit = createDriveInlineEdit({
    visit: createMemo(on(locationKey, () => ({}))),
  });
  const activeSelection = createDriveActiveSelection();
  let focusSearchHandler: (() => void) | undefined;

  const undo = createDriveUndoManager({
    undoMove: async (items) => {
      for (const entry of items) {
        if (entry.entity.type === 'project') {
          setFolders((prev) =>
            prev.map((f) =>
              f.id === entry.entity.id
                ? { ...f, parentId: entry.previousProjectId }
                : f
            )
          );
        } else {
          setDocs((prev) =>
            prev.map((d) =>
              d.id === entry.entity.id
                ? { ...d, projectId: entry.previousProjectId ?? undefined }
                : d
            )
          );
        }
      }
      return true;
    },
    undoRename: async (entity, previousName) => {
      if (entity.type === 'project') {
        setFolders((prev) =>
          prev.map((f) =>
            f.id === entity.id ? { ...f, name: previousName } : f
          )
        );
      } else {
        setDocs((prev) =>
          prev.map((d) =>
            d.id === entity.id ? { ...d, name: previousName } : d
          )
        );
      }
      return true;
    },
    undoTrash: async (items) => {
      for (const entity of items) {
        const found = trashed().find((item) => item.id === entity.id);
        setTrashed((prev) => prev.filter((item) => item.id !== entity.id));
        if (found && found.itemType === 'project') {
          setFolders((prev) => [
            ...prev,
            {
              id: found.id,
              name: found.name,
              parentId: found.parentFolderId ?? null,
              userId: ALICE_ID,
              createdAt: minsAgo(30),
              updatedAt: minsAgo(1),
            },
          ]);
        } else if (found) {
          setDocs((prev) => [
            {
              type: 'document',
              id: found.id,
              name: found.name,
              fileType: found.fileType ?? 'md',
              ownerId: ALICE_ID,
              projectId: found.parentFolderId ?? undefined,
              updatedAt: minsAgo(1),
              createdAt: minsAgo(30),
            },
            ...prev,
          ]);
        }
      }
      return true;
    },
  });

  const trashSource: DriveTrashSource = {
    items: trashed,
    isLoading: () => false,
    isFetching: () => false,
    isLoadingMore: () => false,
    hasMore: () => false,
    error: () => undefined,
    loadMore: async () => {},
    refresh: async () => {},
    restoreItems: async (targets) => {
      const ids = new Set(targets.map((t) => t.id));
      const restoring = trashed().filter((item) => ids.has(item.id));
      setTrashed((prev) => prev.filter((item) => !ids.has(item.id)));
      for (const item of restoring) {
        if (item.itemType === 'project') {
          setFolders((prev) => [
            ...prev,
            {
              id: item.id,
              name: item.name,
              parentId: item.parentFolderId ?? null,
              userId: ALICE_ID,
              createdAt: minsAgo(30),
              updatedAt: minsAgo(1),
            },
          ]);
        } else {
          setDocs((prev) => [
            {
              type: 'document',
              id: item.id,
              name: item.name,
              fileType: item.fileType ?? 'md',
              ownerId: ALICE_ID,
              projectId: item.parentFolderId ?? undefined,
              updatedAt: minsAgo(1),
              createdAt: minsAgo(30),
            },
            ...prev,
          ]);
        }
      }
      return { restored: restoring.length, failed: 0 };
    },
    permanentlyDeleteItems: async (targets) => {
      const ids = new Set(targets.map((t) => t.id));
      const count = trashed().filter((item) => ids.has(item.id)).length;
      setTrashed((prev) => prev.filter((item) => !ids.has(item.id)));
      return { deleted: count, failed: 0 };
    },
  };

  let createdSeq = 1;
  const host: DriveRedesignHostActions = {
    createFolderInline: async (name, parentId) => {
      // Lists the folder under a temporary id while the write runs, as the
      // real host's optimistic overlay does.
      const tempId = `${OPTIMISTIC_FOLDER_ID_PREFIX}${createdSeq}`;
      setFolders((prev) => [
        ...prev,
        {
          id: tempId,
          name: name.trim(),
          parentId,
          userId: ALICE_ID,
          createdAt: minsAgo(0),
          updatedAt: minsAgo(0),
        },
      ]);
      const failed = await shouldFailInlineCommit();
      if (!failed) await holdInlineCreate();
      setFolders((prev) => prev.filter((folder) => folder.id !== tempId));
      if (failed) return undefined;
      const id = `folder-created-${createdSeq++}`;
      setFolders((prev) => [
        ...prev,
        {
          id,
          name: name.trim(),
          parentId,
          userId: ALICE_ID,
          createdAt: minsAgo(0),
          updatedAt: minsAgo(0),
        },
      ]);
      return id;
    },
    openCreateFolderWithFiles: () => {},
    renameEntityInline: async (entity, nextName) => {
      await holdRename();
      if (await shouldFailInlineCommit()) return false;
      const previousName = entity.name;
      if (entity.type === 'project') {
        setFolders((prev) =>
          prev.map((f) => (f.id === entity.id ? { ...f, name: nextName } : f))
        );
      } else {
        setDocs((prev) =>
          prev.map((d) => (d.id === entity.id ? { ...d, name: nextName } : d))
        );
      }
      undo.recordRename({
        entity: {
          id: entity.id,
          type: entity.type === 'project' ? 'project' : 'document',
          name: nextName,
        },
        previousName,
        nextName,
      });
      return true;
    },
    moveEntitiesWithUndo: async (
      entities,
      destinationFolderId,
      destinationName
    ) => {
      const undoItems = entities.map((entity) => ({
        entity: {
          id: entity.id,
          type: (entity.type === 'project' ? 'project' : 'document') as
            | 'project'
            | 'document',
          name: entity.name,
        },
        previousProjectId:
          'projectId' in entity ? (entity.projectId ?? null) : null,
      }));
      for (const entity of entities) {
        if (entity.type === 'project') {
          setFolders((prev) =>
            prev.map((f) =>
              f.id === entity.id ? { ...f, parentId: destinationFolderId } : f
            )
          );
        } else {
          setDocs((prev) =>
            prev.map((d) =>
              d.id === entity.id
                ? { ...d, projectId: destinationFolderId ?? undefined }
                : d
            )
          );
        }
      }
      undo.recordMove({
        items: undoItems,
        destinationFolderId,
        destinationName,
      });
      return true;
    },
    openMoveDialog: () => {},
    trashEntitiesWithUndo: async (entities) => {
      const ids = new Set(entities.map((e) => e.id));
      const newTrash: DriveTrashItem[] = entities.map((entity) => ({
        id: entity.id,
        itemType: entity.type === 'project' ? 'project' : 'document',
        name: entity.name,
        fileType: 'fileType' in entity ? entity.fileType : undefined,
        deletedAt: minsAgo(0),
        updatedAt: minsAgo(0),
        ownerId: ALICE_ID,
        parentFolderId:
          'projectId' in entity ? (entity.projectId ?? null) : null,
      }));
      setFolders((prev) => prev.filter((f) => !ids.has(f.id)));
      setDocs((prev) => prev.filter((d) => !ids.has(d.id)));
      setTrashed((prev) => [...newTrash, ...prev]);
      undo.recordTrash(
        entities.map((e) => ({
          id: e.id,
          type: e.type === 'project' ? 'project' : 'document',
          name: e.name,
        }))
      );
      return true;
    },
    toggleStarEntities: async (entities) => {
      setFavorites((prev) => {
        const next = [...prev];
        for (const entity of entities) {
          const idx = next.findIndex((f) => f.entityId === entity.id);
          if (idx >= 0) {
            next.splice(idx, 1);
          } else {
            next.push({
              entityId: entity.id,
              entityType: entity.type === 'project' ? 'project' : 'document',
              fileType: 'fileType' in entity ? (entity.fileType ?? null) : null,
              sortOrder: next.length,
              createdAt: minsAgo(0),
            });
          }
        }
        return next;
      });
    },
    isStarred: (entity) => favorites().some((f) => f.entityId === entity.id),
    unstarFavorite: async (fav) => {
      setFavorites((prev) => prev.filter((f) => f.entityId !== fav.entityId));
    },
    duplicateEntities: async () => {},
    shareEntities: () => {},
    copyLink: async () => {},
    createNewItem: (blockName) => {
      const id = `doc-created-${createdSeq++}`;
      setDocs((prev) => [
        {
          type: 'document',
          id,
          name: `Untitled ${blockName}`,
          fileType: blockName === 'md' ? 'md' : 'md',
          ownerId: ALICE_ID,
          projectId: state.projectId(),
          updatedAt: minsAgo(0),
          createdAt: minsAgo(0),
        },
        ...prev,
      ]);
    },
    undoLatestWithToast: async () => {
      await undo.undoLatest();
    },
    canMutateEntity: (entity) =>
      !('ownerId' in entity) || entity.ownerId === ALICE_ID,
    openFolderInNewSplit: () => {},
    askAi: async () => {
      setAskAiCalls((count) => count + 1);
    },
  };

  const actions: DriveHostActions = {
    userId: () => ALICE_ID,
    canOpenNewSplit: () => false,
    openEntity: (entity) => {
      if (entity.type === 'project') {
        state.selectFolder(entity.id);
      } else {
        setOpenedLog((prev) => [...prev, entity.name]);
      }
    },
    openShortcut: (entity) => setOpenedLog((prev) => [...prev, entity.name]),
    openFavorite: (_fav, name) => setOpenedLog((prev) => [...prev, name]),
    openCreated: () => true,
    openFolderInNewSplit: () => {},
    shareFolder: () => {},
    uploadFiles: () => {},
    uploadFolder: () => {},
    dropFiles: () => {},
  };

  const knownFolders = createMemo(
    () =>
      new Map<string, KnownFolder>(
        folders().map((f) => [
          f.id,
          { id: f.id, name: f.name, parentId: f.parentId, ownerId: f.userId },
        ])
      )
  );

  const panel = {
    handle: {
      id: 'fixture-pane',
      isFirst: () => true,
      isPopover: () => false,
      content: () => ({ type: 'drive', state: {} }),
    },
    isPanelActive: () => true,
    splitHotkeyScope: scopeId,
    panelRef: () => document.getElementById('fixture-main') ?? undefined,
    contentOffsetTop: () => 0,
  } as unknown as SplitPanelContextType;

  const isTrash = () => {
    const loc = state.value().location;
    return loc.kind === 'tab' && loc.tab === 'trash';
  };
  const isStarred = () => {
    const loc = state.value().location;
    return loc.kind === 'tab' && loc.tab === 'starred';
  };
  // As the real Assets: typed words search the whole library.
  const searchingLibrary = () =>
    !isTrash() &&
    !isStarred() &&
    searchSubmitted() &&
    searchesLibrary(state.value().search);
  const showRootCategories = () => {
    const current = state.value();
    const loc = current.location;
    return (
      loc.kind === 'tab' &&
      loc.tab === 'owned' &&
      !state.projectId() &&
      current.rootView === 'categories' &&
      // As in the app: a search or filter drops straight to results.
      !current.search.trim() &&
      Object.values(current.facets).every((values) => !values?.length)
    );
  };
  const startInlineFolder = () => {
    // As in the app: an imported folder on screen takes the new folder itself.
    const imported = quewdFolderOpen() ? quewdFolderId() : undefined;
    if (imported) {
      startNewFolder(imported);
      return;
    }
    inlineEdit.startCreateFolder({
      parentId: state.projectId() ?? null,
      surface: preferences.viewMode(),
    });
  };

  return (
    <QueryClientProvider client={queryClient}>
      <UserContextProvider>
        <EmailLinksContextProvider>
          <ToastRegion />
          <SplitRouter.Root router={router}>
            <SplitRouter.Scope pane={router.panes()[0]!}>
              {/* As the app's pane: a read that suspends outside the page's
                  own boundaries takes the whole pane out, search box included. */}
              <Suspense fallback={<div data-fixture-pane-loading="" />}>
                <TagSetsProvider tagSets={() => FIXTURE_TAG_SETS}>
                  <DragDropProvider>
                    <DragDropSensors />
                    <KnownFoldersProvider value={knownFolders}>
                      <GlobalAppStateProvider
                        // Item menus read who the viewer muted and unread
                        // notifications; the sidebar listens for new ones.
                        notificationSource={
                          {
                            mutedEntities: () => [],
                            notificationsByEntity: () => ({}),
                            subscribe: () => () => {},
                          } as unknown as NotificationSource
                        }
                        blockOrchestrator={{} as BlockOrchestrator}
                      >
                        <MutationUndoProvider>
                          <SplitPanelContext.Provider value={panel}>
                            <DriveProvider
                              value={{
                                state,
                                source,
                                list,
                                sidebar,
                                actions,
                                tutorials: () => [],
                                redesignEnabled: () => true,
                              }}
                            >
                              <DriveRedesignProvider
                                value={{
                                  preferences,
                                  inlineEdit,
                                  undo,
                                  trash: trashSource,
                                  host,
                                  today: startOfDay(new Date()),
                                  agents: {
                                    myAgents: () => [
                                      {
                                        userId: AGENT_ID,
                                        teamId: 'team-1',
                                        name: 'Research Agent',
                                        createdBy: ALICE_ID,
                                        createdAt: minsAgo(500),
                                        jobDescription: 'Research',
                                        personality: 'Direct',
                                        status: 'running',
                                      },
                                    ],
                                    teamAgents: () => [
                                      {
                                        userId: AGENT_ID,
                                        teamId: 'team-1',
                                        name: 'Research Agent',
                                        createdBy: ALICE_ID,
                                        createdAt: minsAgo(500),
                                        jobDescription: 'Research',
                                        personality: 'Direct',
                                        status: 'running',
                                      },
                                    ],
                                    myAgentIds: () => [AGENT_ID],
                                    teamAgentIds: () => [AGENT_ID],
                                    hasTeamAgents: () => true,
                                  },
                                  shareProvenance: (() => {
                                    const entries = new Map<
                                      string,
                                      DriveShareProvenance
                                    >([
                                      [
                                        driveShareProvenanceKey(
                                          'document',
                                          'doc-shared-direct'
                                        ),
                                        {
                                          entityType: 'document',
                                          entityId: 'doc-shared-direct',
                                          kind: 'direct',
                                        },
                                      ],
                                      [
                                        driveShareProvenanceKey(
                                          'document',
                                          'doc-shared-dm'
                                        ),
                                        {
                                          entityType: 'document',
                                          entityId: 'doc-shared-dm',
                                          kind: 'dm',
                                          channelId: 'dm-bob',
                                        },
                                      ],
                                      [
                                        driveShareProvenanceKey(
                                          'document',
                                          'doc-shared-channel'
                                        ),
                                        {
                                          entityType: 'document',
                                          entityId: 'doc-shared-channel',
                                          kind: 'channel',
                                          channelId: 'ch-eng',
                                          channelName: 'engineering',
                                        },
                                      ],
                                      [
                                        driveShareProvenanceKey(
                                          'document',
                                          'doc-shared-sla'
                                        ),
                                        {
                                          entityType: 'document',
                                          entityId: 'doc-shared-sla',
                                          kind: 'team',
                                          teamId: 'team-1',
                                          teamName: 'Acme Core',
                                        },
                                      ],
                                      [
                                        driveShareProvenanceKey(
                                          'project',
                                          'folder-partner'
                                        ),
                                        {
                                          entityType: 'project',
                                          entityId: 'folder-partner',
                                          kind: 'channel',
                                          channelId: 'ch-partners',
                                          channelName: 'partnerships',
                                        },
                                      ],
                                    ]);
                                    return {
                                      byKey: () => entries,
                                      get: (entity: {
                                        type: string;
                                        id: string;
                                      }) =>
                                        entries.get(
                                          driveShareProvenanceKey(
                                            entity.type,
                                            entity.id
                                          )
                                        ),
                                      isLoading: () => false,
                                      hasError: () => false,
                                      refresh: () => {},
                                    };
                                  })(),
                                  createFolderContents,
                                  ...activeSelection,
                                  ...createTrashMenuRegistry(),
                                  focusSearch: () => focusSearchHandler?.(),
                                  registerFocusSearch: (handler) => {
                                    focusSearchHandler = handler;
                                    return () => {
                                      if (focusSearchHandler === handler) {
                                        focusSearchHandler = undefined;
                                      }
                                    };
                                  },
                                }}
                              >
                                <div
                                  ref={(el) => attachGlobalDOMScope(el)}
                                  data-ask-ai-calls={askAiCalls()}
                                  class="flex h-screen w-screen overflow-hidden bg-page text-ink"
                                >
                                  <Show when={realPanel}>
                                    <MobileSettingsProvider>
                                      <ChannelDirectoryProvider
                                        directory={staticChannelDirectory(
                                          () => []
                                        )}
                                      >
                                        <SidebarPrefsProvider>
                                          <SidePanel />
                                        </SidebarPrefsProvider>
                                      </ChannelDirectoryProvider>
                                    </MobileSettingsProvider>
                                  </Show>
                                  <ChannelDirectoryProvider
                                    directory={staticChannelDirectory(() => [])}
                                  >
                                    <div
                                      id="fixture-main"
                                      ref={attachSplit}
                                      // The split panel's own surface, as in the app.
                                      class="flex size-full min-h-0 min-w-0 flex-1 overflow-hidden bg-panel"
                                    >
                                      <Show
                                        when={isMobileFixture}
                                        fallback={
                                          <ViewShell.Root
                                            contentLayout="collection"
                                            asidePreferenceKey="documents"
                                            aside={{
                                              preserveDuringResize: false,
                                            }}
                                            main={{ preferredWidth: 680 }}
                                          >
                                            <ViewShell.Aside>
                                              <Show
                                                when={
                                                  !realSidebar && !realPanel
                                                }
                                                fallback={
                                                  realPanel ? (
                                                    <DriveRedesignSidebar
                                                      onStartInlineFolder={
                                                        startInlineFolder
                                                      }
                                                    />
                                                  ) : (
                                                    <div class="flex h-full flex-col overflow-y-auto border-r border-edge-muted bg-panel p-2">
                                                      <div class="mb-2">
                                                        <DriveRedesignCreateMenu
                                                          presentation="sidebar"
                                                          onStartInlineFolder={() =>
                                                            undefined
                                                          }
                                                        />
                                                      </div>
                                                      <DriveRedesignSidebarContent />
                                                      <DriveSidebarFooter />
                                                    </div>
                                                  )
                                                }
                                              >
                                                <nav
                                                  aria-label="Drive views"
                                                  class="flex h-full flex-col gap-1 border-r border-edge-muted bg-panel p-3 text-sm"
                                                >
                                                  <button
                                                    type="button"
                                                    class="rounded-lg px-2.5 py-1.5 text-left hover:bg-hover"
                                                    onClick={() =>
                                                      state.selectTab('owned')
                                                    }
                                                  >
                                                    My Drive
                                                  </button>
                                                  <button
                                                    type="button"
                                                    class="rounded-lg px-2.5 py-1.5 text-left hover:bg-hover"
                                                    onClick={() =>
                                                      state.selectTab('recent')
                                                    }
                                                  >
                                                    Recent
                                                  </button>
                                                  <button
                                                    type="button"
                                                    class="rounded-lg px-2.5 py-1.5 text-left hover:bg-hover"
                                                    onClick={() =>
                                                      state.selectTab('shared')
                                                    }
                                                  >
                                                    Shared with me
                                                  </button>
                                                  <button
                                                    type="button"
                                                    class="rounded-lg px-2.5 py-1.5 text-left hover:bg-hover"
                                                    onClick={() =>
                                                      state.selectTab('starred')
                                                    }
                                                  >
                                                    Starred
                                                  </button>
                                                  <button
                                                    type="button"
                                                    class="rounded-lg px-2.5 py-1.5 text-left hover:bg-hover"
                                                    onClick={() =>
                                                      state.selectTab('trash')
                                                    }
                                                  >
                                                    Trash
                                                  </button>
                                                  <div class="mt-3 px-2.5 text-xs font-semibold text-ink-muted">
                                                    Folders
                                                  </div>
                                                  <For
                                                    each={folders().filter(
                                                      (f) =>
                                                        !f.parentId &&
                                                        f.userId === ALICE_ID
                                                    )}
                                                  >
                                                    {(folder) => (
                                                      <button
                                                        type="button"
                                                        class="rounded-lg px-2.5 py-1.5 text-left hover:bg-hover"
                                                        onClick={() =>
                                                          state.selectFolder(
                                                            folder.id
                                                          )
                                                        }
                                                      >
                                                        {folder.name}
                                                      </button>
                                                    )}
                                                  </For>
                                                </nav>
                                              </Show>
                                            </ViewShell.Aside>
                                            <CollectionPanes
                                              hasDetail={false}
                                              list={
                                                <div class="flex size-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-panel">
                                                  <DriveRedesignHeader
                                                    onStartInlineFolder={
                                                      startInlineFolder
                                                    }
                                                  />
                                                  <ViewShell.Content>
                                                    <div class="flex size-full min-h-0 min-w-0 flex-row overflow-hidden">
                                                      <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                                                        {/* As the app: the list has its own boundary under the header. */}
                                                        <Suspense
                                                          fallback={
                                                            <div data-fixture-list-loading="" />
                                                          }
                                                        >
                                                          <DriveCreateContextMenu
                                                            disabled={
                                                              isTrash() ||
                                                              isStarred()
                                                            }
                                                            onStartInlineFolder={
                                                              startInlineFolder
                                                            }
                                                          >
                                                            <TypeAlbumFrame
                                                              album={fixtureFrameAlbum()}
                                                            >
                                                              <Switch>
                                                                <Match
                                                                  when={soundsOpen()}
                                                                >
                                                                  <QuewdSounds />
                                                                </Match>
                                                                <Match
                                                                  when={searchingLibrary()}
                                                                >
                                                                  <QuewdSearchView
                                                                    query={
                                                                      state.value()
                                                                        .search
                                                                    }
                                                                    onLeave={() =>
                                                                      state.setSearch(
                                                                        ''
                                                                      )
                                                                    }
                                                                    uploads={
                                                                      <UploadsSearchResults
                                                                        onLeave={() =>
                                                                          state.setSearch(
                                                                            ''
                                                                          )
                                                                        }
                                                                      />
                                                                    }
                                                                  />
                                                                </Match>
                                                                <Match
                                                                  when={mediaOpen()}
                                                                >
                                                                  <DriveRedesignMedia />
                                                                </Match>
                                                                <Match
                                                                  when={quewdFolderOpen()}
                                                                >
                                                                  <QuewdFolderView
                                                                    mode={preferences.viewMode()}
                                                                  />
                                                                </Match>
                                                                <Match
                                                                  when={fixtureEmptySideView()}
                                                                >
                                                                  {(view) => (
                                                                    <DriveRedesignSideEmpty
                                                                      view={view()}
                                                                    />
                                                                  )}
                                                                </Match>
                                                                <Match
                                                                  when={isTrash()}
                                                                >
                                                                  <DriveRedesignTrash />
                                                                </Match>
                                                                <Match
                                                                  when={isStarred()}
                                                                >
                                                                  <DriveRedesignStarred />
                                                                </Match>
                                                                <Match
                                                                  when={showRootCategories()}
                                                                >
                                                                  <FixtureRootCategories />
                                                                </Match>
                                                                <Match
                                                                  when={
                                                                    preferences.viewMode() ===
                                                                    'grid'
                                                                  }
                                                                >
                                                                  <DriveRedesignGrid
                                                                    onStartInlineFolder={
                                                                      startInlineFolder
                                                                    }
                                                                  />
                                                                </Match>
                                                                <Match
                                                                  when={true}
                                                                >
                                                                  <DriveRedesignList
                                                                    onStartInlineFolder={
                                                                      startInlineFolder
                                                                    }
                                                                  />
                                                                </Match>
                                                              </Switch>
                                                            </TypeAlbumFrame>
                                                          </DriveCreateContextMenu>
                                                        </Suspense>
                                                      </div>
                                                    </div>
                                                  </ViewShell.Content>
                                                </div>
                                              }
                                            >
                                              {null}
                                            </CollectionPanes>
                                          </ViewShell.Root>
                                        }
                                      >
                                        <DriveRedesignMobileWorkspace />
                                      </Show>
                                    </div>
                                  </ChannelDirectoryProvider>
                                  <div data-testid="opened-log" class="sr-only">
                                    {openedLog().join('|')}
                                  </div>
                                  <ImperativeDialogHost />
                                  <QuewdFileViewer />
                                </div>
                              </DriveRedesignProvider>
                            </DriveProvider>
                          </SplitPanelContext.Provider>
                        </MutationUndoProvider>
                      </GlobalAppStateProvider>
                    </KnownFoldersProvider>
                  </DragDropProvider>
                </TagSetsProvider>
              </Suspense>
            </SplitRouter.Scope>
          </SplitRouter.Root>
        </EmailLinksContextProvider>
      </UserContextProvider>
    </QueryClientProvider>
  );
}

const root = document.getElementById('root');
if (root) {
  render(
    () => (
      <AnalyticsContextProvider>
        <PosthogProvider>
          <CreateContextProvider focusedPaneId={() => 'fixture-pane'}>
            <MemoryRouter>
              <Route path="*" component={DriveRedesignFixture} />
            </MemoryRouter>
          </CreateContextProvider>
        </PosthogProvider>
      </AnalyticsContextProvider>
    ),
    root
  );
}
