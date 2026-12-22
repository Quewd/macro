/**
 * "+ New" is one shape (Eric 2026-12-21: "The new button has like a different
 * shape out inside the rectangle with round edges. Remove it."). The button
 * paints itself, graphite key face, rim and shadow, and the element around it
 * paints nothing, so no second surface can show a corner of its own, pressed
 * or not. Its corner is `--radius-control`, the one every button uses.
 */
export const NEW_BUTTON_WRAP = 'pointer-events-auto flex shrink-0';

export const NEW_BUTTON =
  'quewd-glass-blue relative flex h-(--mobile-chrome-button-size) shrink-0 items-center justify-center gap-1.5 rounded-control pl-3 pr-4 text-base font-medium whitespace-nowrap';
