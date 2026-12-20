import { type Accessor, createSignal, onCleanup, Show } from 'solid-js';
import type { QuewCardProgress } from '../../core/quew-card';
import clipboardMarker from './quew-card-assets/clipboard-3d.png';
import swirlGlyph from './quew-card-assets/quewd-swirl-white.svg?url';

/** One clock for a whole list: every card's countdown and bar turn together. */
export function createMinuteClock(): Accessor<number> {
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 60_000);
  onCleanup(() => clearInterval(timer));
  return now;
}

/** The time bar: logo circle, fill, end marker, then the track. */
export function QuewTimeBar(props: { progress: QuewCardProgress }) {
  const full = () => props.progress.hasFill && props.progress.percent >= 100;
  return (
    <div
      class="quew-bar"
      role="img"
      aria-label={
        props.progress.hasFill
          ? `${Math.floor(props.progress.percent)}% of the time to the due date has passed`
          : 'No time running'
      }
      data-tone={props.progress.tone}
      data-full={full() ? 'true' : undefined}
      data-marker="true"
      style={{ '--quew-time-fraction': `${props.progress.percent / 100}` }}
    >
      <span class="quew-bar-logo" aria-hidden="true">
        <img src={swirlGlyph} alt="" width={14} height={14} />
      </span>
      <Show when={props.progress.hasFill}>
        <span class="quew-bar-fill" aria-hidden="true" />
      </Show>
      <span class="quew-bar-marker" aria-hidden="true">
        <img src={clipboardMarker} alt="" width={20} height={20} />
      </span>
      <Show when={!full()}>
        <span class="quew-bar-track" aria-hidden="true" />
      </Show>
    </div>
  );
}
