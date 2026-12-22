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

/** Which way the phone is held; a resting gap is learned for each. */
export type ViewportOrientation = 'portrait' | 'landscape';

/**
 * The resting gap learned for each orientation (unknown reads as none), and
 * whether a keyboard has been seen since the viewport last came back to rest.
 */
export type RestingGaps = Partial<Record<ViewportOrientation, number>> & {
  keyboardSeen?: boolean;
};

export function viewportOrientation(
  width: number,
  height: number
): ViewportOrientation {
  return width > height ? 'landscape' : 'portrait';
}

/**
 * Learn the resting gap: how far the visual viewport sits short of the page
 * with no keyboard (an installed iOS app runs a status bar short). Never while
 * a field is focused or the keyboard is known to be up, never from a shrink
 * as big as a keyboard, and, once a keyboard has been seen, not until the
 * viewport is back at or under the gap it had: the last frames of a keyboard
 * closing after a blur are not taken for the gap. A `settled` reading, taken
 * once nothing has moved for a moment, is the gap whatever came before: a
 * dialog, the microphone or a voice message can change it while a field has
 * focus and no keyboard ever closes (Eric's iPhone, 2026-12-21).
 */
export function learnRestingGap(
  gaps: RestingGaps,
  orientation: ViewportOrientation,
  measured: number,
  state: { editing: boolean; keyboardVisible: boolean; settled?: boolean }
): RestingGaps {
  if (state.editing || state.keyboardVisible || measured > KEYBOARD_MIN_INSET) {
    return gaps.keyboardSeen ? gaps : { ...gaps, keyboardSeen: true };
  }
  if (
    !state.settled &&
    gaps.keyboardSeen &&
    measured > restingGapFor(gaps, orientation)
  ) {
    return gaps;
  }
  if (gaps[orientation] === measured && !gaps.keyboardSeen) return gaps;
  return { ...gaps, [orientation]: measured, keyboardSeen: false };
}

/**
 * The resting gap for how the phone is held now. One not learned yet (just
 * rotated with the keyboard up) reads as none: the composer may then sit a
 * gap higher than needed, never behind the keyboard.
 */
export function restingGapFor(
  gaps: RestingGaps,
  orientation: ViewportOrientation
): number {
  return gaps[orientation] ?? 0;
}

/**
 * The inset a floating composer should rise by, measured from where the
 * visual viewport sits at rest. The resting gap lifts nothing, and a keyboard
 * opened on top of it lifts by the keyboard alone. While a field has focus
 * anything past the gap counts, a hardware keyboard's short shortcut bar
 * included. With no field focused, a keyboard-sized cover still lifts, and a
 * composer already lifted follows the keyboard down as it closes rather than
 * dropping behind it.
 */
export function composerKeyboardInset(state: {
  inset: number;
  restingInset: number;
  editing: boolean;
  lifted: number;
}): number {
  const over = Math.max(0, state.inset - state.restingInset);
  return state.editing || over > KEYBOARD_MIN_INSET || state.lifted > 0
    ? over
    : 0;
}
