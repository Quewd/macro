import { cn } from '@ui/utils/classname';
import { type Accessor, createSignal, onCleanup, Show } from 'solid-js';
import {
  type QuewCardProgress,
  type QuewCountdown,
  quewCountdown,
} from '../../core/quew-card';
import clipboardMarker from './quew-card-assets/clipboard-3d.png';
import swirlGlyph from './quew-card-assets/quewd-swirl-white.svg?url';

/** One clock for a whole list: every card's countdown and bar turn together. */
export function createMinuteClock(): Accessor<number> {
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 60_000);
  onCleanup(() => clearInterval(timer));
  return now;
}

/** "2d | 4h | 12m" to the deadline; red and "+" once it is late. */
export function QuewCardCountdown(props: {
  due: number | null;
  now: number;
  closed: boolean;
  /** What a closed card's clock reads, e.g. "Complete". */
  closedLabel: string | undefined;
}) {
  const remaining = (): QuewCountdown | null =>
    props.closed ? null : quewCountdown(props.due, props.now);
  return (
    <Show
      when={remaining()}
      fallback={
        <span class="quew-card-clock-empty">
          {(props.closed ? props.closedLabel : undefined) ?? '—'}
        </span>
      }
    >
      {(left) => (
        <span
          class={cn('quew-countdown', left().urgent && 'quew-countdown-urgent')}
          data-overdue={left().overdue ? 'true' : undefined}
          aria-label={`${left().overdue ? 'Overdue by' : 'Time remaining'}: ${left().days}d ${left().hours}h ${left().minutes}m`}
        >
          <span class="quew-countdown-units" aria-hidden="true">
            <span>
              {left().overdue ? '+' : ''}
              {left().days}d
            </span>
            <span class="quew-countdown-separator" />
            <span>{left().hours}h</span>
            <span class="quew-countdown-separator" />
            <span>{left().minutes}m</span>
          </span>
        </span>
      )}
    </Show>
  );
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
