import { createSignal, getOwner, onCleanup } from 'solid-js';

/**
 * One clock for every waiting row: a single one-second interval runs while
 * any row shows a wait, and stops when the last one unmounts.
 */
const [now, setNow] = createSignal(Date.now());
let subscribers = 0;
let interval: ReturnType<typeof setInterval> | undefined;

/** The shared "now", ticking each second while a waiting row is mounted. */
export function useWaitingNow(): () => number {
  if (!getOwner()) return now;
  subscribers += 1;
  if (!interval) {
    setNow(Date.now());
    interval = setInterval(() => setNow(Date.now()), 1000);
  }
  onCleanup(() => {
    subscribers -= 1;
    if (subscribers > 0 || !interval) return;
    clearInterval(interval);
    interval = undefined;
  });
  return now;
}
