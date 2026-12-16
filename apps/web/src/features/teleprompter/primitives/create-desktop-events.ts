import { createSignal, onCleanup, onMount } from 'solid-js';
import type { DesktopPrompter, PedalStatus } from '../queries/desktop-bridge';

const RETRY_MS = 5000;

/** Follows the pedal and the prompter window while the page is open. */
export function createDesktopEvents(
  desktop: DesktopPrompter,
  on: { press: (key: number) => void; screenClosed: () => void }
) {
  const [status, setStatus] = createSignal<PedalStatus | 'failed'>('missing');
  let stop: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const start = async () => {
    const watching = await desktop.watch((event) => {
      if (event.type === 'press') on.press(event.key);
      else if (event.type === 'screenClosed') on.screenClosed();
      else setStatus(event.status);
    });
    if (watching.isErr()) {
      if (disposed) return;
      setStatus('failed');
      retry = setTimeout(start, RETRY_MS);
      return;
    }
    stop = watching.value;
    if (disposed) stop();
  };
  onMount(start);
  onCleanup(() => {
    disposed = true;
    clearTimeout(retry);
    stop?.();
  });

  return status;
}
