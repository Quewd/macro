import StopIcon from '@icon/system/regular/stop.svg';
import { Button, Surface } from '@ui';
import { Match, Show, Switch } from 'solid-js';
import { render } from 'solid-js/web';
import { formatElapsed } from '../core/recording';
import { screenRecorder } from '../screen-recorder';

/** The floating strip shown from Start until the recording is saved. */
function RecordingBar() {
  const recorder = screenRecorder();
  const phase = () => recorder.state().phase;
  const failure = () => {
    const state = recorder.state();
    return state.phase === 'failed' ? state.message : undefined;
  };

  return (
    <Show when={phase() !== 'idle' && phase() !== 'starting'}>
      {/* On the toast layer: Stop must stay reachable over an open dialog. */}
      <div class="fixed inset-x-0 bottom-6 z-toast-region flex justify-center pointer-events-none">
        <Surface
          depth={2}
          class="pointer-events-auto flex size-fit items-center gap-3 rounded-full px-4 py-2 text-sm text-ink shadow-lg"
          role="status"
          aria-label="Qapture recording"
        >
          <Switch>
            <Match when={phase() === 'recording'}>
              <span class="size-2.5 rounded-full bg-failure animate-pulse" />
              <span class="tabular-nums">
                Qapture recording {formatElapsed(recorder.elapsedMs())}
              </span>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  void recorder.stop();
                }}
              >
                <StopIcon class="size-3.5" />
                Stop
              </Button>
            </Match>
            <Match when={phase() === 'saving'}>
              <span>Saving Qapture to Assets…</span>
            </Match>
            <Match when={failure()}>
              {(message) => (
                <>
                  <span class="max-w-md">{message()}</span>
                  <Show when={recorder.canRetry()}>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        void recorder.retry();
                      }}
                    >
                      Try again
                    </Button>
                  </Show>
                  <Button variant="ghost" size="sm" onClick={recorder.dismiss}>
                    {recorder.canRetry() ? 'Discard' : 'Dismiss'}
                  </Button>
                </>
              )}
            </Match>
          </Switch>
        </Surface>
      </div>
    </Show>
  );
}

let mounted = false;

/**
 * Puts the bar on the page once. It is not part of the screen that starts a
 * recording, so it stays while the user moves around the app.
 */
export function mountRecordingBar() {
  if (mounted) return;
  mounted = true;
  const host = document.createElement('div');
  document.body.append(host);
  render(() => <RecordingBar />, host);
}
