import { isTouchDevice } from '@core/mobile/isTouchDevice';
import RecordIcon from '@icon/system/regular/record.svg';
import XIcon from '@icon/system/regular/x.svg';
import { Button, Dialog, Surface, ToggleSwitch } from '@ui';
import { createSignal, Show } from 'solid-js';
import { screenRecorder } from '../screen-recorder';
import { mountRecordingBar } from './recording-bar';

/**
 * Starts a screen recording: choose microphone and camera here, then the
 * screen or window in the picker. Not offered on phones, which cannot share
 * a screen.
 */
export function RecordScreenButton() {
  const recorder = screenRecorder();
  const [isOpen, setIsOpen] = createSignal(false);
  const [microphone, setMicrophone] = createSignal(true);
  const [camera, setCamera] = createSignal(false);
  const busy = () => recorder.state().phase !== 'idle';

  function start() {
    setIsOpen(false);
    mountRecordingBar();
    void recorder.start({ microphone: microphone(), camera: camera() });
  }

  return (
    <Show when={!isTouchDevice()}>
      <Button
        variant="secondary"
        size="sm"
        class="gap-1.5 px-2"
        disabled={busy()}
        onClick={() => setIsOpen(true)}
      >
        <RecordIcon class="size-3.5" />
        <span>Record</span>
      </Button>
      <Dialog open={isOpen()} onOpenChange={setIsOpen} class="w-sm">
        <Surface depth={2} class="rounded-xl">
          <div class="flex flex-col text-ink">
            <div class="shrink-0 flex flex-row items-center px-2 gap-1 border-b border-b-edge-muted h-10">
              <Dialog.CloseButton as={Button} variant="ghost" size="icon-sm">
                <XIcon class="size-3.5 shrink-0 pointer-events-none" />
              </Dialog.CloseButton>
              <Dialog.Title as="span" class="text-sm font-medium p-0 m-0">
                Record your screen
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
                You choose the screen or window next. The recording is saved to
                Assets and opens for review when you stop.
              </p>
              <div class="flex justify-end">
                <Button variant="primary" size="sm" onClick={start}>
                  <RecordIcon class="size-3.5" />
                  Start recording
                </Button>
              </div>
            </div>
          </div>
        </Surface>
      </Dialog>
    </Show>
  );
}
