import { fireAndForget } from '@core/util/fireAndForget';
import { makeEventListener } from '@solid-primitives/event-listener';
import { createMemo, createSignal, onCleanup, Show } from 'solid-js';
import { PrompterStage } from '../components/prompter-stage';
import { keyAction } from '../core/controls';
import { pixelsPerSecond } from '../core/playback';
import { parseScript } from '../core/script';
import { LINE_HEIGHT } from '../core/stage';
import {
  CHANNEL,
  parseSyncMessage,
  type ScreenState,
  type SyncMessage,
} from '../core/sync';

/** Keeps the display awake while the window is open, where that is possible. */
async function keepAwake() {
  if (document.visibilityState !== 'visible') return;
  try {
    await navigator.wakeLock?.request('screen');
  } catch {
    // Not allowed here: the display follows the Mac's own setting.
  }
}

async function toggleFullScreen() {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
}

/**
 * The prompter window: only the script, drawn from what the teleprompter page
 * sends. It holds no data of its own, so without that page it stays black.
 */
export function ScreenView() {
  const channel = new BroadcastChannel(CHANNEL);
  const send = (message: SyncMessage) => channel.postMessage(message);
  const [state, setState] = createSignal<ScreenState>();
  const script = createMemo(() => parseScript(state()?.text ?? ''));

  channel.onmessage = (event) => {
    const message = parseSyncMessage(event.data);
    if (message?.type === 'state') setState(message.state);
    else if (message?.type === 'ask') send({ type: 'opened' });
    else if (message?.type === 'close') window.close();
  };
  send({ type: 'opened' });
  fireAndForget(keepAwake(), 'teleprompter-wake-lock');
  makeEventListener(document, 'visibilitychange', () =>
    fireAndForget(keepAwake(), 'teleprompter-wake-lock')
  );
  makeEventListener(window, 'pagehide', () => send({ type: 'closed' }));
  makeEventListener(window, 'keydown', (event) => {
    // On a single display this window covers everything, without a cursor.
    if (event.key === 'Escape') return send({ type: 'exit' });
    const action = keyAction(event);
    if (!action) return;
    event.preventDefault();
    send({ type: 'action', action });
  });
  onCleanup(() => channel.close());

  return (
    <div
      class="fixed inset-0 cursor-none bg-[black]"
      onDblClick={() =>
        fireAndForget(toggleFullScreen(), 'teleprompter-full-screen')
      }
    >
      <Show when={state()}>
        {(shown) => (
          <PrompterStage
            lines={script().lines}
            fontSize={shown().fontSize}
            velocity={pixelsPerSecond(
              shown().speed,
              shown().fontSize * LINE_HEIGHT
            )}
            playback={shown().playback}
            mirrorX={shown().mirrorX}
            mirrorY={shown().mirrorY}
          />
        )}
      </Show>
    </div>
  );
}
