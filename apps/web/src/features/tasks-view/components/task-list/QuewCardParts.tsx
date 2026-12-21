import { cn } from '@ui/utils/classname';
import { type Accessor, createSignal, For, onCleanup, Show } from 'solid-js';
import {
  type QuewCardProgress,
  type QuewCountdown,
  quewCountdown,
} from '../../core/quew-card';
import {
  quewCardClockFace,
  TASK_WAITING_ON_REQUIREMENTS,
  type TaskClock,
} from '../../core/task-card-face';
import clipboardMarker from './quew-card-assets/clipboard-3d.png';
import swirlGlyph from './quew-card-assets/quewd-swirl-white.svg?url';

/** One clock for a whole list: every card's countdown and bar turn together. */
export function createMinuteClock(): Accessor<number> {
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 60_000);
  onCleanup(() => clearInterval(timer));
  return now;
}

// One second ticker shared by every clock on screen; it runs only while at
// least one clock is mounted.
const [second, setSecond] = createSignal(Date.now());
let secondUsers = 0;
let secondTimer: ReturnType<typeof setInterval> | undefined;

/** The legacy Quew clock ticks every second. */
export function useSecondClock(): Accessor<number> {
  secondUsers += 1;
  if (secondTimer === undefined) {
    setSecond(Date.now());
    secondTimer = setInterval(() => setSecond(Date.now()), 1000);
  }
  onCleanup(() => {
    secondUsers -= 1;
    if (secondUsers === 0 && secondTimer !== undefined) {
      clearInterval(secondTimer);
      secondTimer = undefined;
    }
  });
  return second;
}

/**
 * The legacy Quew clock (legacy.quewd.com). `inline` is the card's
 * bottom-right DD:HH:MM:SS (`QuewCountdown`); `boxes` is the order page's
 * big digits split by thin rules, Days / Hours / Minutes / Seconds under
 * each pair, blue while running, red under "Late by" once late.
 */
export function QuewClock(props: {
  clock: TaskClock;
  variant: 'inline' | 'boxes';
}) {
  const ticking = () => {
    const c = props.clock;
    return c.state === 'running' || c.state === 'late' ? c : undefined;
  };
  return (
    <Show
      when={ticking()}
      fallback={
        <span
          class="quew-clock"
          data-variant={props.variant}
          data-state={props.clock.state}
          data-tone={'tone' in props.clock ? props.clock.tone : undefined}
        >
          {props.clock.text}
        </span>
      }
    >
      {(c) => (
        <span
          class="quew-clock"
          data-testid="quew-countdown"
          data-variant={props.variant}
          data-state={c().state}
          data-urgent={c().urgent ? 'true' : undefined}
          role="timer"
          aria-label={`${c().label}: ${c().text}`}
        >
          <Show
            when={props.variant === 'boxes'}
            fallback={<span aria-hidden="true">{c().text}</span>}
          >
            <Show when={c().state === 'late'}>
              <span class="quew-clock-label">{c().label}</span>
            </Show>
            <span class="quew-clock-units" aria-hidden="true">
              <For each={c().units}>
                {(unit) => (
                  <span class="quew-clock-unit">
                    <strong>{unit.value}</strong>
                    <span>{unit.unit}</span>
                  </span>
                )}
              </For>
            </span>
          </Show>
        </span>
      )}
    </Show>
  );
}

/**
 * The legacy list card's countdown (QuewCountdown, inlineFormat
 * "compactMinutes"): "2d | 4h | 12m" to the deadline, red inside the last 12
 * hours, red and "+" once late. A closed card reads its label ("Complete");
 * an open card with no due date shows nothing, unless its order is missing
 * its requirements ("Waiting on order requirements").
 */
export function QuewCardCountdown(props: {
  due: number | null;
  now: number;
  closed: boolean;
  /** The task carries an order that is missing its requirements. */
  awaitingRequirements?: boolean;
  /** What a closed card's clock reads, e.g. "Complete". */
  closedLabel: string | undefined;
  /** "Complete" reads at the clock's size (legacy); other labels are captions. */
  complete?: boolean;
}) {
  const remaining = (): QuewCountdown | null =>
    props.closed ? null : quewCountdown(props.due, props.now);
  const face = () =>
    quewCardClockFace({
      closed: props.closed,
      hasCountdown: remaining() !== null,
      awaitingRequirements: props.awaitingRequirements === true,
    });
  return (
    <Show
      when={remaining()}
      fallback={
        <Show when={face() !== 'none'}>
          <Show
            when={face() === 'waiting'}
            fallback={
              <span
                class="quew-card-clock-empty"
                data-state={props.complete ? 'complete' : 'closed'}
              >
                {props.closedLabel ?? '\u2014'}
              </span>
            }
          >
            <span class="quew-card-clock-empty" data-state="waiting">
              {TASK_WAITING_ON_REQUIREMENTS}
            </span>
          </Show>
        </Show>
      }
    >
      {(left) => (
        <span
          class={cn('quew-countdown', left().urgent && 'quew-countdown-urgent')}
          data-testid="quew-countdown"
          data-overdue={left().overdue ? 'true' : undefined}
          role="timer"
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
export function QuewTimeBar(props: {
  progress: QuewCardProgress;
  /** The list card hides the marker while there is no due date (legacy);
   * the task page keeps it. */
  hideWaitingMarker?: boolean;
  /** The task carries an order that is missing its requirements. */
  awaitingRequirements?: boolean;
}) {
  const full = () => props.progress.hasFill && props.progress.percent >= 100;
  const marker = () => props.progress.marker || !props.hideWaitingMarker;
  return (
    <div
      class="quew-bar"
      role="img"
      aria-label={
        props.progress.hasFill
          ? `${Math.floor(props.progress.percent)}% of the time to the due date has passed`
          : marker()
            ? 'No time running'
            : props.awaitingRequirements
              ? 'Waiting on order requirements; the time starts with a due date'
              : 'No due date'
      }
      data-tone={props.progress.tone}
      data-full={full() ? 'true' : undefined}
      data-marker={marker() ? 'true' : undefined}
      style={{ '--quew-time-fraction': `${props.progress.percent / 100}` }}
    >
      <span class="quew-bar-logo" aria-hidden="true">
        <img src={swirlGlyph} alt="" width={14} height={14} />
      </span>
      <Show when={props.progress.hasFill}>
        <span class="quew-bar-fill" aria-hidden="true" />
      </Show>
      <Show when={marker()}>
        <span class="quew-bar-marker" aria-hidden="true">
          <img src={clipboardMarker} alt="" width={20} height={20} />
        </span>
      </Show>
      <Show when={!full()}>
        <span class="quew-bar-track" aria-hidden="true" />
      </Show>
    </div>
  );
}
