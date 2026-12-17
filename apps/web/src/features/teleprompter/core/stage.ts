/**
 * Every view draws the same 1920 × 1080 page and scales it to fit, so lines
 * break at the same words on the laptop and on the prompter, and one position
 * means the same line on both.
 */
export const STAGE_WIDTH = 1920;
export const STAGE_HEIGHT = 1080;
export const LINE_HEIGHT = 1.35;

/** Where each script line sits inside the text column, in stage pixels. */
export interface StageLayout {
  tops: number[];
  heights: number[];
  /** The furthest the text scrolls: its last row on the reading line. */
  end: number;
}

/** The scale that fits the whole page into a box. */
export function fitStage(width: number, height: number): number {
  return Math.min(width / STAGE_WIDTH, height / STAGE_HEIGHT);
}

/** Dims every row but the one on the reading line, `top` stage pixels down. */
export function readingMask(top: number, row: number): string {
  const dim = 'rgb(0 0 0 / 0.45)';
  return `linear-gradient(to bottom, ${dim} ${top}px, black ${top}px, black ${top + row}px, ${dim} ${top + row}px)`;
}

/** The script line at `position`. */
export function lineAt(layout: StageLayout, position: number): number {
  let low = 0;
  let high = layout.tops.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (layout.tops[middle] <= position) low = middle;
    else high = middle - 1;
  }
  return Math.max(0, low);
}

/**
 * The position in `to` that shows the words `position` showed in `from`, so a
 * new text size keeps the reader's place.
 */
export function movePosition(
  from: StageLayout,
  to: StageLayout,
  position: number
): number {
  const line = lineAt(from, position);
  const top = from.tops[line];
  if (top === undefined || to.tops[line] === undefined) return 0;
  const height = from.heights[line];
  const within = height > 0 ? (position - top) / height : 0;
  return Math.min(to.end, to.tops[line] + within * to.heights[line]);
}
