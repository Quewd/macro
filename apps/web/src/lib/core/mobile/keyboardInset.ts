/** The parts of window.visualViewport the inset needs; tests pass their own. */
export type VisualViewportBox = { height: number; offsetTop: number };

/**
 * How far the on-screen keyboard covers a container's bottom edge: the
 * container's bottom (layout coordinates) minus the visual viewport's bottom.
 * Zero when nothing covers it, so an already shrunk layout (iOS --dvh squish)
 * is never lifted twice.
 */
export function keyboardBottomInset(
  containerBottom: number,
  viewport: VisualViewportBox | null | undefined
): number {
  if (!viewport) return 0;
  return Math.max(
    0,
    Math.round(containerBottom - (viewport.offsetTop + viewport.height))
  );
}

/**
 * Below this many px a shrink of the visual viewport is browser chrome (a URL
 * bar collapsing, a find bar), not the on-screen keyboard.
 */
export const KEYBOARD_MIN_INSET = 80;

/**
 * How much of the layout viewport's bottom the keyboard covers right now: what
 * a `position: fixed; bottom: 0` element must rise by to stay visible.
 */
export function layoutKeyboardInset(): number {
  if (typeof window === 'undefined') return 0;
  return keyboardBottomInset(window.innerHeight, window.visualViewport);
}

/**
 * The inset a floating composer should rise by. A shrink too small to be a
 * keyboard (an installed iOS app's visual viewport runs a status bar short of
 * the page) lifts nothing unless the keyboard is known to be up.
 */
export function composerKeyboardInset(
  inset: number,
  keyboardVisible: boolean
): number {
  return keyboardVisible || inset > KEYBOARD_MIN_INSET ? inset : 0;
}
