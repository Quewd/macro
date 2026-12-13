import { createSignal, getOwner, onCleanup } from 'solid-js';

/**
 * One clock for every conversation row: a single one-minute interval runs
 * while any row needs to know when its chat becomes a past one, and stops
 * when the last one unmounts.
 */
const [now, setNow] = createSignal(Date.now());
let subscribers = 0;
let interval: ReturnType<typeof setInterval> | undefined;

/** The shared "now", ticking each minute while a row is mounted. */
export function useMinuteNow(): () => number {
  if (!getOwner()) return now;
  subscribers += 1;
  if (!interval) {
    setNow(Date.now());
    interval = setInterval(() => setNow(Date.now()), 60_000);
  }
  onCleanup(() => {
    subscribers -= 1;
    if (subscribers > 0 || !interval) return;
    clearInterval(interval);
    interval = undefined;
  });
  return now;
}
