/**
 * The loader leading an open agent turn: the Quewd swirl drawn as a 5×5 dot
 * matrix (the mark without its badge dot). It turns in 45° steps while its
 * dots brighten one at a time in a scattered order, on the
 * `agent-working-twirl` and `agent-working-dot` keyframes in `index.css`.
 */

import { For, Show } from 'solid-js';

/** One dot's brighten-and-fade; matches `agent-working-dot` in `index.css`. */
const TWINKLE_MS = 1400;

/**
 * The swirl, row by row: the tail rising at the top right, the ring around,
 * and the top of the ring curling down into the hook in the middle. `#` is a
 * dot.
 */
export const SWIRL_ROWS = ['...#.', '.##.#', '#.#.#', '#...#', '.###.'];

/** A scattered order through the dots, so no path reads as it twinkles. */
const TWINKLE_ORDER = [0, 7, 3, 10, 1, 8, 5, 11, 2, 9, 4, 6];

/** When each cell, row by row, brightens within a cycle; null has no dot. */
export const SWIRL_OFFSETS_MS: (number | null)[] = (() => {
  const dotCount = SWIRL_ROWS.join('').split('#').length - 1;
  let dot = 0;
  return SWIRL_ROWS.join('')
    .split('')
    .map((cell) =>
      cell === '#'
        ? Math.round(((TWINKLE_ORDER[dot++] ?? 0) * TWINKLE_MS) / dotCount)
        : null
    );
})();

export function WorkingDots() {
  return (
    <span
      aria-hidden="true"
      data-quewd-swirl-loader
      class="agent-working-twirl grid size-[13px] shrink-0 grid-cols-5 gap-[0.75px] text-ink-muted"
    >
      <For each={SWIRL_OFFSETS_MS}>
        {(offset) => (
          <Show when={offset !== null} fallback={<span />}>
            <span
              class="agent-working-dot size-[2px] rounded-full bg-current"
              // Negative delays start each dot mid-cycle, so none wait dim on mount.
              style={{ 'animation-delay': `${(offset ?? 0) - TWINKLE_MS}ms` }}
            />
          </Show>
        )}
      </For>
    </span>
  );
}
