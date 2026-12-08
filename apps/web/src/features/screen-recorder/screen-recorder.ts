import { globalSplitManager } from '@app/signal/splitLayout';
import { toast } from '@core/component/Toast/Toast';
import { uploadFile } from '@core/util/upload';
import { createRoot } from 'solid-js';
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
  toast.success('Recording saved to Assets');
  globalSplitManager()?.openWithSplit({
    type: 'video',
    id: result.documentId,
  });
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

let recorder: ScreenRecorder | undefined;

/**
 * The app's one recorder. It outlives the screen that started it, so a
 * recording carries on while the user moves around the app.
 */
export function screenRecorder(): ScreenRecorder {
  recorder ??= createRoot(() =>
    createScreenRecorder({
      startRecording: startScreenRecording,
      save: saveToAssets,
      describeStartError,
      now: () => performance.now(),
      everyTick: (tick) => {
        const timer = window.setInterval(tick, TICK_MS);
        return () => window.clearInterval(timer);
      },
    })
  );
  return recorder;
}
