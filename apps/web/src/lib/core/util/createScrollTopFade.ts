import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { type Accessor, createEffect, onCleanup } from 'solid-js';

/** How far down content fades into the page as it scrolls off the top. */
const FADE_PX = 48;

/**
 * The app's standard top edge: no line under a title row, content fades into
 * the page as it scrolls beneath it, and stays clear at rest.
 */
export function createScrollTopFade(
  scrollRef: Accessor<HTMLElement | undefined>
) {
  createEffect(() => {
    const element = scrollRef();
    if (!element || isTouchDevice()) return;

    const previousMask = element.style.maskImage;
    const update = () => {
      const height = Math.min(FADE_PX, Math.max(0, element.scrollTop));
      element.style.maskImage =
        height > 0
          ? `linear-gradient(to bottom, transparent, black ${height}px)`
          : previousMask;
    };

    element.addEventListener('scroll', update, { passive: true });
    update();
    onCleanup(() => {
      element.removeEventListener('scroll', update);
      element.style.maskImage = previousMask;
    });
  });
}
