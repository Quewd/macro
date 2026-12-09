/** Where the native browser view goes: over its split, or hidden. */
export type ViewBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PlacementInput = {
  /** The split's page area is still in the document. */
  connected: boolean;
  rect: { x: number; y: number; width: number; height: number };
  /** The app window is hidden or minimized. */
  pageHidden: boolean;
  /** An app menu, dialog or popover is open; a native view would cover it. */
  covered: boolean;
  /**
   * Its desktop tab is in the background: the parked layer keeps the split's
   * size but is invisible.
   */
  parked: boolean;
};

/**
 * The bounds the browser view takes, in CSS pixels of the app window, or
 * undefined to hide it. A split parked in another tab, closed, collapsed to
 * nothing, or under an open menu hides its page.
 */
export function browserBoundsFor(
  input: PlacementInput
): ViewBounds | undefined {
  if (!input.connected || input.pageHidden || input.covered || input.parked)
    return;
  const { x, y, width, height } = input.rect;
  if (width < 1 || height < 1) return;
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/** Whether moving from `before` to `after` needs a message to the shell. */
export function boundsChanged(
  before: ViewBounds | undefined,
  after: ViewBounds | undefined
): boolean {
  if (before === undefined || after === undefined) return before !== after;
  return (
    before.x !== after.x ||
    before.y !== after.y ||
    before.width !== after.width ||
    before.height !== after.height
  );
}
