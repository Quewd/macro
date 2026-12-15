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

export {
  assetsSideView,
  mediaOpen,
  setAssetsSideView,
  setSoundsOpen,
  soundsOpen,
};
