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

const FOLDERS_OPEN_KEY = 'quewd:assets-folders:open';
const FOLDERS_OPEN_VALUE = z.enum(['true', 'false']);

/** Whether the side panel's Assets row shows its folders; kept per device. */
const [assetsFoldersOpen, setAssetsFoldersOpen] = createRoot(() =>
  makePersistedState(createSignal(true), {
    storages: {
      restore: () => {
        const parsed = FOLDERS_OPEN_VALUE.safeParse(
          localStorage.getItem(FOLDERS_OPEN_KEY)
        );
        return parsed.success ? parsed.data === 'true' : undefined;
      },
      write: (value) => localStorage.setItem(FOLDERS_OPEN_KEY, String(value)),
    },
  })
);

/** The Assets page shown in the side panel, while there is one. */
const [assetsPanel, setAssetsPanel] = createSignal<
  { openRoot: () => void } | undefined
>();

export {
  assetsFoldersOpen,
  assetsPanel,
  assetsSideView,
  mediaOpen,
  openQuewdFolder,
  quewdFolderId,
  quewdFolderOpen,
  setAssetsFoldersOpen,
  setAssetsPanel,
  setAssetsSideView,
  setSoundsOpen,
  soundsOpen,
};
