import { globalSplitManager } from '@app/signal/splitLayout';
import { toast } from '@core/component/Toast/Toast';
import { holdAutomaticReload } from '@core/util/reloadForNewerBuild';
import { uploadFile } from '@core/util/upload';
import { createEffect, createRoot, createSignal, onCleanup } from 'solid-js';
import {
  RecordingUnsupportedError,
  startScreenRecording,
} from './browser/screen-recording';
import {
  createScreenRecorder,
  type ScreenRecorder,
} from './primitives/create-screen-recorder';

const TICK_MS = 500;

/** Uploads the recording to Assets and opens it in the review player. */
async function saveToAssets(file: File): Promise<void> {
  const result = await uploadFile(file, 'dss');
  if (result.failed || result.type !== 'document') {
    throw new Error('The recording could not be saved to Assets.');
  }
  toast.success('Qapture saved to Assets');
  // The file is safe by now: a player that fails to open is not a failed
  // save, and must not offer to upload the recording a second time.
  try {
    globalSplitManager()?.openWithSplit({
      type: 'video',
      id: result.documentId,
    });
  } catch (error) {
    console.error('Could not open the saved recording', error);
  }
}

/** Asks before the window closes on a recording that is not saved yet. */
function warnBeforeClosing(event: BeforeUnloadEvent) {
  event.preventDefault();
}

function describeStartError(error: unknown): string {
  if (error instanceof RecordingUnsupportedError) {
    return 'This app cannot record video here.';
  }
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return 'Quewd was not allowed to record. Check Screen Recording, microphone and camera access in System Settings.';
  }
  return 'The recording could not start.';
}

const [qaptureOpen, setQaptureOpen] = createSignal(false);

/** Whether Qapture's options are showing, and how the rail closes them. */
export { qaptureOpen, setQaptureOpen };

/**
 * Shows Qapture's options from anywhere in the app (the rail, the create
 * menu). Does nothing while a recording is running or being saved.
 */
export function openQapture() {
  if (screenRecorder().state().phase !== 'idle') return;
  setQaptureOpen(true);
}

let recorder: ScreenRecorder | undefined;

/**
 * The app's one recorder. It outlives the screen that started it, so a
 * recording carries on while the user moves around the app.
 */
export function screenRecorder(): ScreenRecorder {
  recorder ??= createRoot(() => {
    const created = createScreenRecorder({
      startRecording: startScreenRecording,
      save: saveToAssets,
      describeStartError,
      now: () => performance.now(),
      everyTick: (tick) => {
        const timer = window.setInterval(tick, TICK_MS);
        return () => window.clearInterval(timer);
      },
    });
    // A recording lives in memory until it is saved: a reload into a newer
    // build, or a closed window, would lose it.
    createEffect(() => {
      const phase = created.state().phase;
      const unsaved =
        phase === 'recording' ||
        phase === 'saving' ||
        (phase === 'failed' && created.canRetry());
      if (!unsaved) return;
      const releaseReloadHold = holdAutomaticReload();
      window.addEventListener('beforeunload', warnBeforeClosing);
      onCleanup(() => {
        releaseReloadHold();
        window.removeEventListener('beforeunload', warnBeforeClosing);
      });
    });
    return created;
  });
  return recorder;
}
