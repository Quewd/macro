import { isTouchDevice } from '@core/mobile/isTouchDevice';
import RecordIcon from '@icon/system/regular/record.svg';
import XIcon from '@icon/system/regular/x.svg';
import { Button, Dialog, Surface, ToggleSwitch } from '@ui';
import { createEffect, createSignal, Show } from 'solid-js';
import { openQapture, qaptureOpen, setQaptureOpen } from '../qapture-open';
import { screenRecorder } from '../screen-recorder';
import { mountRecordingBar } from './recording-bar';

/**
 * Qapture's place on the rail: records the screen, for screen recordings
 * only. Choose microphone and camera here, then the screen or window in the
 * picker. Not offered on phones, which cannot share a screen. The options
 * also open from the create menu, so they live here, where the rail is always
 * mounted.
 */
export function QaptureRailButton(props: { showButton?: boolean }) {
  const recorder = screenRecorder();
  const [microphone, setMicrophone] = createSignal(true);
  const [camera, setCamera] = createSignal(false);
  const busy = () => recorder.state().phase !== 'idle';
  // One recording at a time: a request made while one is running is dropped.
  createEffect(() => {
    if (busy() && qaptureOpen()) setQaptureOpen(false);
  });

  function start() {
    setQaptureOpen(false);
    mountRecordingBar();
    void recorder.start({ microphone: microphone(), camera: camera() });
  }

  return (
    <Show when={!isTouchDevice()}>
      <Show when={props.showButton !== false}>
        <Button
          aria-label="Qapture"
          tooltip={{
            content: 'Qapture: record your screen',
            placement: 'right',
          }}
          variant="ghost"
          size="icon-md"
          class="size-10 shrink-0 cursor-default rounded-xl"
          draggable={false}
          disabled={busy()}
          data-sidebar-next-item="qapture"
          onClick={openQapture}
        >
          <RecordIcon class="size-6" />
        </Button>
      </Show>
      <Dialog open={qaptureOpen()} onOpenChange={setQaptureOpen} class="w-sm">
        <Surface depth={2} class="rounded-xl">
          <div class="flex flex-col text-ink">
            <div class="shrink-0 flex flex-row items-center px-2 gap-1 border-b border-b-edge-muted h-10">
              <Dialog.CloseButton as={Button} variant="ghost" size="icon-sm">
                <XIcon class="size-3.5 shrink-0 pointer-events-none" />
              </Dialog.CloseButton>
              <Dialog.Title as="span" class="text-sm font-medium p-0 m-0">
                Qapture
              </Dialog.Title>
            </div>
            <div class="flex flex-col p-4 gap-4 text-sm">
              <ToggleSwitch
                size="md"
                label="Microphone"
                checked={microphone()}
                onChange={setMicrophone}
              />
              <ToggleSwitch
                size="md"
                label="Camera bubble"
                checked={camera()}
                onChange={setCamera}
              />
              <p class="text-ink-muted">
                Record your screen. You choose the screen or window next. The
                recording is saved to Assets and opens for review when you stop.
              </p>
              <div class="flex justify-end">
                <Button variant="primary" size="sm" onClick={start}>
                  <RecordIcon class="size-3.5" />
                  Start Qapture
                </Button>
              </div>
            </div>
          </div>
        </Surface>
      </Dialog>
    </Show>
  );
}
