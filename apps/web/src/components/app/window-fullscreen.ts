import { fireAndForget } from '@core/util/fireAndForget';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { onCleanup } from 'solid-js';

const SURFACE = 'window-fullscreen';

/** What the title bar needs from a window to follow full screen. */
export type FullscreenSource = {
  isFullscreen: () => Promise<boolean>;
  onResized: (handler: () => void) => Promise<UnlistenFn>;
};

/**
 * Reports the window entering and leaving full screen. A drag-resize sends
 * many events: it asks once a frame and keeps only the latest answer, so a
 * late reply never undoes a newer one. Call in a reactive owner.
 */
export function watchFullscreen(
  source: FullscreenSource,
  onChange: (fullscreen: boolean) => void
) {
  let asked = 0;
  let frame = 0;
  const sync = async () => {
    const request = ++asked;
    const fullscreen = await source.isFullscreen();
    if (request === asked) onChange(fullscreen);
  };
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => fireAndForget(sync(), SURFACE));
  };
  fireAndForget(sync(), SURFACE);
  const unlisten = source.onResized(schedule);
  onCleanup(() => {
    cancelAnimationFrame(frame);
    fireAndForget(stopListening(unlisten), SURFACE);
  });
}

async function stopListening(unlisten: Promise<UnlistenFn>): Promise<void> {
  const stop = await unlisten;
  // UnlistenFn returns the unlisten IPC promise despite its void type.
  fireAndForget(stop(), SURFACE);
}
