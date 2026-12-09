/**
 * The working loader's mark: the Quewd swirl (without its badge dot) as a
 * 13×13 dot matrix sampled from `quewd-swirl-white.svg`, and when each dot
 * twinkles.
 */

/** One dot's brighten-and-fade; matches `agent-working-dot` in `index.css`. */
export const TWINKLE_MS = 1400;

/**
 * The swirl, row by row (`#` is a dot): the tail rising at the top right, the
 * thick ring around, and its top curling down into the hook in the middle.
 */
export const SWIRL_ROWS = [
  '.............',
  '..........##.',
  '...####..###.',
  '.#######..###',
  '.########.###',
  '###...###.###',
  '###.....#.###',
  '###.......###',
  '###......###.',
  '.###....####.',
  '..#########..',
  '...#######...',
  '.....##......',
];

/** A dot's radius in grid cells; the rest of the cell is the gap. */
export const DOT_RADIUS = 0.38;

/** Steps through the dots in a scattered order, so no path reads. */
const SCATTER_STEP = 37;

export type SwirlDot = { x: number; y: number; delayMs: number };

/** Every dot's centre, in grid cells, and when it brightens within a cycle. */
export const SWIRL_DOTS: SwirlDot[] = (() => {
  const cells = SWIRL_ROWS.flatMap((row, y) =>
    [...row].flatMap((cell, x) => (cell === '#' ? [{ x, y }] : []))
  );
  return cells.map((cell, index) => ({
    x: cell.x + 0.5,
    y: cell.y + 0.5,
    delayMs: Math.round(
      (((index * SCATTER_STEP) % cells.length) * TWINKLE_MS) / cells.length
    ),
  }));
})();
