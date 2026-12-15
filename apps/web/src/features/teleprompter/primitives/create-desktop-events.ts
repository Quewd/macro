import { createSignal, onCleanup, onMount } from 'solid-js';
import type { DesktopPrompter, PedalStatus } from '../queries/desktop-bridge';

/** Follows the pedal and the prompter window while the page is open. */
export function createDesktopEvents(
  desktop: DesktopPrompter,
  on: { press: (key: number) => void; screenClosed: () => void }
) {
  const [status, setStatus] = createSignal<PedalStatus | 'failed'>('missing');
  let stop: (() => void) | undefined;
  let disposed = false;

  onMount(async () => {
    const watching = await desktop.watch((event) => {
      if (event.type === 'press') on.press(event.key);
      else if (event.type === 'screenClosed') on.screenClosed();
      else setStatus(event.status);
    });
    if (watching.isErr()) {
      setStatus('failed');
      return;
    }
    stop = watching.value;
    if (disposed) stop();
  });
  onCleanup(() => {
    disposed = true;
    stop?.();
  });

  return status;
}
