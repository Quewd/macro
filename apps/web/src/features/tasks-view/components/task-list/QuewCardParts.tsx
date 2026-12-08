import { cn } from '@ui/utils/classname';
import { type Accessor, createSignal, onCleanup, Show } from 'solid-js';
import {
  type QuewCardProgress,
  type QuewCountdown,
  quewCountdown,
} from '../../core/quew-card';

/** The card's own clock: the countdown and the bar read in whole minutes. */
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
  closedLabel: string;
}) {
  const remaining = (): QuewCountdown | null =>
    props.closed ? null : quewCountdown(props.due, props.now);
  return (
    <Show
      when={remaining()}
      fallback={
        <span class="quew-card-clock-empty">
          {props.closed ? props.closedLabel : '—'}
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
      aria-label={`${Math.floor(props.progress.percent)}% of the time to the due date has passed`}
      data-tone={props.progress.tone}
      data-full={full() ? 'true' : undefined}
      data-marker={props.progress.hasFill ? 'true' : undefined}
      style={{ '--quew-time-fraction': `${props.progress.percent / 100}` }}
    >
      <span class="quew-bar-logo" aria-hidden="true">
        <img src="/quew/quewd-swirl-white.svg" alt="" width={14} height={14} />
      </span>
      <Show when={props.progress.hasFill}>
        <span class="quew-bar-fill" aria-hidden="true" />
        <span class="quew-bar-marker" aria-hidden="true">
          <img src="/quew/clipboard-3d.png" alt="" width={20} height={20} />
        </span>
      </Show>
      <Show when={!full()}>
        <span class="quew-bar-track" aria-hidden="true" />
      </Show>
    </div>
  );
}
