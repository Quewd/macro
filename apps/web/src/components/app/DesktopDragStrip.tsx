import { hasOverlayTitleBar } from '@core/util/platform';
import { Show } from 'solid-js';

/**
 * The macOS desktop app draws its title bar over the page, so only elements
 * marked `data-tauri-drag-region` move the window. Signed-in pages get that
 * from the app's title bar; signed-out pages (sign-in, onboarding) render
 * outside it and mount this strip instead.
 */
export function DesktopDragStrip() {
  return (
    <Show when={hasOverlayTitleBar()}>
      <div
        data-tauri-drag-region
        aria-hidden="true"
        // One layer under the window controls, so the title bar's buttons
        // (sidebar, back) stay clickable while the rest of the strip drags.
        class="fixed top-0 inset-x-0 h-[40px] z-[calc(var(--z-index-window-controls)-1)]"
      />
    </Show>
  );
}
