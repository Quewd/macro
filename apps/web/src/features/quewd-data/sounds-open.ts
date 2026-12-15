import { createSignal } from 'solid-js';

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

export {
  assetsSideView,
  mediaOpen,
  openQuewdFolder,
  quewdFolderId,
  quewdFolderOpen,
  setAssetsSideView,
  setSoundsOpen,
  soundsOpen,
};
