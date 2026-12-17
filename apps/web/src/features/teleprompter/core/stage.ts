import { type Look, rowsPerMinute } from './settings';

/**
 * Every view draws the same 1920 × 1080 page and scales it to fit, so lines
 * break at the same words on the laptop and on the prompter, and one position
 * means the same line on both.
 */
export const STAGE_WIDTH = 1920;
export const STAGE_HEIGHT = 1080;
/** A line at 100 percent spacing, against its text size. */
const SINGLE_SPACING = 1.15;
/** The part of the page a margin of 100 percent leaves empty on each side. */
const MARGIN_AT_FULL = 0.4;
/**
 * How far down the window the lowest reading row sits: low, but still clear of
 * the pointer under the text.
 */
const LOWEST_READING = 0.75;

export const lineHeight = (look: Pick<Look, 'lineSpacing'>) =>
  (SINGLE_SPACING * look.lineSpacing) / 100;
export const rowHeight = (look: Pick<Look, 'textSize' | 'lineSpacing'>) =>
  look.textSize * lineHeight(look);

/** Stage pixels per second. */
export const scrollVelocity = (
  look: Pick<Look, 'textSize' | 'lineSpacing' | 'scrollSpeed'>
) => (rowsPerMinute(look.scrollSpeed) / 60) * rowHeight(look);

/** The part of the page the text shows in, and the row being read. */
export function textWindow(
  look: Pick<
    Look,
    'marginX' | 'marginY' | 'textSize' | 'lineSpacing' | 'readingPosition'
  >
) {
  const side = (look.marginX / 100) * MARGIN_AT_FULL * STAGE_WIDTH;
  const top = (look.marginY / 100) * MARGIN_AT_FULL * STAGE_HEIGHT;
  const height = STAGE_HEIGHT - 2 * top;
  const row = rowHeight(look);
  return {
    side,
    top,
    height,
    row,
    /** The top of the reading row, from the top of the window. */
    reading:
      Math.max(0, height - row) *
      LOWEST_READING *
      (1 - look.readingPosition / 100),
  };
}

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
  const dim = 'rgb(0 0 0 / 0.5)';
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
