/**
 * The loader leading an open agent turn: the Quewd swirl mark (without its
 * badge dot) drawn in dots, a 13×13 dot matrix sampled from
 * `quewd-swirl-white.svg`. It turns in 45° steps while its dots brighten one
 * at a time in a scattered order, on the `agent-working-twirl` and
 * `agent-working-dot` keyframes in `index.css`.
 */

import { For } from 'solid-js';
import { DOT_RADIUS, SWIRL_DOTS, SWIRL_ROWS, TWINKLE_MS } from './swirl-dots';

export function WorkingDots() {
  const size = SWIRL_ROWS.length;
  return (
    <svg
      aria-hidden="true"
      data-quewd-swirl-loader
      viewBox={`0 0 ${size} ${size}`}
      fill="currentColor"
      class="agent-working-twirl size-[13px] shrink-0 text-ink-muted"
    >
      <For each={SWIRL_DOTS}>
        {(dot) => (
          <circle
            class="agent-working-dot"
            cx={dot.x}
            cy={dot.y}
            r={DOT_RADIUS}
            // Negative delays start each dot mid-cycle, so none wait dim on mount.
            style={{ 'animation-delay': `${dot.delayMs - TWINKLE_MS}ms` }}
          />
        )}
      </For>
    </svg>
  );
}
