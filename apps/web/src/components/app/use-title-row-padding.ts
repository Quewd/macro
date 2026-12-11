import { SplitPanelContext } from '@components/app/split-layout/context';
import { hasOverlayTitleBar } from '@core/util/platform';
import {
  type Accessor,
  createEffect,
  createSignal,
  on,
  onCleanup,
  useContext,
} from 'solid-js';
import {
  TITLE_BAR_HEIGHT,
  titleBarControlsEnd,
  titleRowPadding,
} from './title-bar-layout';

/**
 * With no title bar, the window's controls float at the top left: a title
 * row that starts under them (its split's navigation hidden, or a view with
 * none) starts its content past them. Desktop app only. Returns the left
 * padding the row needs, or undefined when its own padding already clears
 * them (or it is not on the window's top row).
 */
export function useTitleRowPadding(
  row: Accessor<HTMLElement | null | undefined>,
  ownPadding: number
): Accessor<number | undefined> {
  const split = useContext(SplitPanelContext);
  const [rowPlace, setRowPlace] = createSignal({ left: 0, top: 0 });
  createEffect(
    // A row also moves without resizing (splits swapped, the controls
    // moved for full screen): measure again when either changes.
    on([row, titleBarControlsEnd, () => split?.handle.isFirst?.()], ([el]) => {
      if (!el || !hasOverlayTitleBar() || split?.isInlinePreview) return;
      const measure = () => {
        const { left, top } = el.getBoundingClientRect();
        const place = rowPlace();
        if (place.left !== left || place.top !== top)
          setRowPlace({ left, top });
      };
      const resize = new ResizeObserver(measure);
      resize.observe(el);
      window.addEventListener('resize', measure);
      measure();
      // The layout settles a frame after the change that moved the row.
      const frame = requestAnimationFrame(measure);
      onCleanup(() => {
        cancelAnimationFrame(frame);
        resize.disconnect();
        window.removeEventListener('resize', measure);
      });
    })
  );
  // Only rows on the window's top row (not one lower down, in a dialog).
  return () =>
    hasOverlayTitleBar() &&
    !split?.isInlinePreview &&
    rowPlace().top < TITLE_BAR_HEIGHT
      ? titleRowPadding({
          rowLeft: rowPlace().left,
          controlsEnd: titleBarControlsEnd(),
          ownPadding,
        })
      : undefined;
}
