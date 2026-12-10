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
