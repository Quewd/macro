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
 * The inset a floating composer should rise by, measured from where the
 * visual viewport sits at rest. An installed iOS app's viewport runs a status
 * bar short of the page even with no keyboard: that resting gap lifts nothing,
 * and a keyboard opened on top of it lifts by the keyboard alone. While a text
 * field has focus anything past the resting gap counts, a hardware keyboard's
 * short shortcut bar included; with no field focused nothing is a keyboard.
 */
export function composerKeyboardInset(state: {
  inset: number;
  restingInset: number;
  editing: boolean;
}): number {
  return state.editing ? Math.max(0, state.inset - state.restingInset) : 0;
}
