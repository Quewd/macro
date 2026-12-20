import { type Accessor, createSignal, For, onCleanup, Show } from 'solid-js';
import type { QuewCardProgress } from '../../core/quew-card';
import type { TaskClock } from '../../core/task-card-face';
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
          data-tone={
            props.clock.state !== 'running' && props.clock.state !== 'late'
              ? props.clock.tone
              : undefined
          }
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
