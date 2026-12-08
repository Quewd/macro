import {
  captureScreenSource,
  listScreenCaptureSources,
  requestScreenCaptureAccess,
} from '@channel/Call/desktop-screen-capture';
import { pickScreenSource } from '@channel/Call/ScreenSourcePicker';
import {
  pickRecordingFormat,
  RECORDING_CHUNK_MS,
  recordingFileName,
  VIDEO_BITS_PER_SECOND,
} from '../core/recording';
import { composeCameraBubble } from './camera-bubble';

export type RecordingOptions = { microphone: boolean; camera: boolean };

export type ScreenRecording = {
  /** Ends the recording and resolves the finished file. */
  stop: () => Promise<File>;
  /** Called once if the screen stops being shared from outside the app. */
  onScreenEnded: (listener: () => void) => void;
};

export class RecordingUnsupportedError extends Error {}

/** What the recording needs from the browser; replaced in tests. */
export type RecordingBrowser = {
  isTypeSupported: (mimeType: string) => boolean;
  /** The screen or window to record; nothing when the picker is dismissed. */
  openScreen: () => Promise<MediaStreamTrack | undefined>;
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  compose: typeof composeCameraBubble;
  createRecorder: (
    tracks: MediaStreamTrack[],
    options: MediaRecorderOptions
  ) => MediaRecorder;
  now: () => Date;
};

/**
 * The macOS app shows its own picker, as calls do; a browser shows its own.
 */
async function openScreen(): Promise<MediaStreamTrack | undefined> {
  const listed = await listScreenCaptureSources();
  if (listed.isErr()) {
    if (listed.error.kind === 'native') throw listed.error.error;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: false,
      });
      return stream.getVideoTracks()[0];
    } catch (error) {
      // The browser reports a dismissed picker as a refusal.
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        return undefined;
      }
      throw error;
    }
  }
  if (!listed.value.hasAccess) await requestScreenCaptureAccess();
  const source = await pickScreenSource(listed.value);
  if (!source) return undefined;
  return captureScreenSource(source.id);
}

const browser: RecordingBrowser = {
  isTypeSupported: (mimeType) =>
    typeof MediaRecorder !== 'undefined' &&
    MediaRecorder.isTypeSupported(mimeType),
  openScreen,
  getUserMedia: (constraints) =>
    navigator.mediaDevices.getUserMedia(constraints),
  compose: composeCameraBubble,
  createRecorder: (tracks, options) =>
    new MediaRecorder(new MediaStream(tracks), options),
  now: () => new Date(),
};

/**
 * Starts recording the screen the user picks, with the microphone and a
 * camera bubble when asked. Resolves nothing if the picker is dismissed.
 * Every track it opened is stopped when the recording stops or fails to start.
 */
export async function startScreenRecording(
  options: RecordingOptions,
  deps: RecordingBrowser = browser
): Promise<ScreenRecording | undefined> {
  const recordingFormat = pickRecordingFormat(deps.isTypeSupported);
  if (!recordingFormat) throw new RecordingUnsupportedError();

  const screen = await deps.openScreen();
  if (!screen) return undefined;

  const opened: MediaStreamTrack[] = [screen];
  let releaseBubble: (() => void) | undefined;
  const release = () => {
    releaseBubble?.();
    for (const track of opened) track.stop();
  };

  try {
    const tracks: MediaStreamTrack[] = [];
    if (options.camera) {
      const [camera] = (
        await deps.getUserMedia({ video: true })
      ).getVideoTracks();
      if (!camera) throw new Error('Camera returned no video track');
      opened.push(camera);
      const bubble = deps.compose(screen, camera);
      releaseBubble = bubble.release;
      tracks.push(bubble.track);
    } else {
      tracks.push(screen);
    }
    if (options.microphone) {
      const [microphone] = (
        await deps.getUserMedia({ audio: true })
      ).getAudioTracks();
      if (!microphone) throw new Error('Microphone returned no audio track');
      opened.push(microphone);
      tracks.push(microphone);
    }

    const startedAt = deps.now();
    const chunks: Blob[] = [];
    const recorder = deps.createRecorder(tracks, {
      mimeType: recordingFormat.mimeType,
      videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
    });
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };

    let stopped: Promise<File> | undefined;
    const stop = () => {
      stopped ??= new Promise<File>((resolve, reject) => {
        recorder.onstop = () => {
          release();
          const file = new File(
            chunks,
            recordingFileName(startedAt, recordingFormat),
            { type: recordingFormat.fileType }
          );
          if (file.size === 0) reject(new Error('The recording is empty'));
          else resolve(file);
        };
        recorder.onerror = () => {
          release();
          reject(new Error('The recording failed'));
        };
        if (recorder.state === 'inactive') recorder.onstop?.(new Event('stop'));
        else recorder.stop();
      });
      return stopped;
    };

    recorder.start(RECORDING_CHUNK_MS);
    return {
      stop,
      onScreenEnded: (listener) => {
        screen.addEventListener('ended', listener, { once: true });
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}
