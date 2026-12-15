import { createSignal, onCleanup, onMount } from 'solid-js';
import type { DesktopPrompter, PedalStatus } from '../queries/desktop-bridge';

/** Follows the Stream Deck Pedal while the page is open. */
export function createPedal(
  desktop: DesktopPrompter,
  onPress: (key: number) => void
) {
  const [status, setStatus] = createSignal<PedalStatus | 'failed'>('missing');
  let stop: (() => void) | undefined;
  let disposed = false;

  onMount(async () => {
    const watching = await desktop.watchPedal((event) => {
      if (event.type === 'press') onPress(event.key);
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
