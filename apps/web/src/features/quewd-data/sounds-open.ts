import { makePersistedState } from '@app/lib/persistence';
import { createRoot, createSignal } from 'solid-js';
import { z } from 'zod';

/**
 * Assets rows that show their own pane instead of the folder view. Sounds has
 * data (Audio) and Media is a landing of the media types; the Effects rows
 * (LUTs/Overlays/Transitions) have no backing data yet and show an empty view.
 */
export type AssetsSideView =
  | 'sounds'
  | 'media'
  | 'recordings'
  | 'quewd-folder'
  | 'luts'
  | 'overlays'
  | 'transitions';

const [assetsSideView, setAssetsSideView] = createSignal<
  AssetsSideView | undefined
>();

/** Whether the Assets pane shows Sounds instead of the folder view. */
const soundsOpen = () => assetsSideView() === 'sounds';
const setSoundsOpen = (open: boolean) =>
  setAssetsSideView(open ? 'sounds' : undefined);

/** Whether the Assets pane shows the Media landing instead of the folder view. */
const mediaOpen = () => assetsSideView() === 'media';

/** The imported folder whose contents the Assets pane shows (side view 'quewd-folder'). */
const [quewdFolderId, setQuewdFolderId] = createSignal<string | undefined>();
const quewdFolderOpen = () => assetsSideView() === 'quewd-folder';
/** Shows an imported folder's contents in the main area. */
const openQuewdFolder = (id: string) => {
  setQuewdFolderId(id);
  setAssetsSideView('quewd-folder');
};
/** Leaves the imported folder view. */
const closeQuewdFolders = () => setAssetsSideView(undefined);
/** The imported folder on screen, or '' when none is: what the address holds. */
const shownQuewdFolder = () =>
  quewdFolderOpen() ? (quewdFolderId() ?? '') : '';

const OPEN_VALUE = z.enum(['true', 'false']);

/** An open or closed state kept per device. */
const persistedOpen = (key: string, initial: boolean) =>
  createRoot(() =>
    makePersistedState(createSignal(initial), {
      storages: {
        restore: () => {
          const parsed = OPEN_VALUE.safeParse(localStorage.getItem(key));
          return parsed.success ? parsed.data === 'true' : undefined;
        },
        write: (value) => localStorage.setItem(key, String(value)),
      },
    })
  );

/** Whether the side panel's Assets row shows its folders: closed until opened. */
const [assetsFoldersOpen, setAssetsFoldersOpen] = persistedOpen(
  'quewd:assets-folders:open',
  false
);

/**
 * The same for the All row of the Assets sheet on a phone. The sheet is opened
 * to see the folders, so it starts open.
 */
const [assetsSheetOpen, setAssetsSheetOpen] = persistedOpen(
  'quewd:assets-sheet:open',
  true
);

/** The Assets page shown in the side panel, while there is one. */
const [assetsPanel, setAssetsPanel] = createSignal<
  { openRoot: () => void } | undefined
>();

export {
  assetsFoldersOpen,
  assetsPanel,
  assetsSheetOpen,
  assetsSideView,
  closeQuewdFolders,
  mediaOpen,
  openQuewdFolder,
  quewdFolderId,
  quewdFolderOpen,
  setAssetsFoldersOpen,
  setAssetsPanel,
  setAssetsSheetOpen,
  setAssetsSideView,
  setSoundsOpen,
  shownQuewdFolder,
  soundsOpen,
};
