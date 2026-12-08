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
  /**
   * Called once if the recording ends without Stop: the screen stops being
   * shared from outside the app, or the recorder stops by itself. Call `stop`
   * to collect the file.
   */
  onEnded: (listener: () => void) => void;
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

    // The screen can be unshared while the camera or microphone is asked for.
    if (screen.readyState === 'ended') {
      release();
      return undefined;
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

    let ended = false;
    let endedListener: (() => void) | undefined;
    const notifyEnded = () => {
      if (ended) return;
      ended = true;
      endedListener?.();
    };

    // Watched from the start, so a recorder that stops or fails by itself
    // still hands over everything recorded until then.
    const finished = new Promise<File>((resolve, reject) => {
      const finish = () => {
        release();
        const file = new File(
          chunks,
          recordingFileName(startedAt, recordingFormat),
          { type: recordingFormat.fileType }
        );
        if (file.size === 0) reject(new Error('Qapture recorded nothing.'));
        else resolve(file);
        notifyEnded();
      };
      recorder.onstop = finish;
      recorder.onerror = finish;
    });
    // Nothing may be waiting on it yet; `stop` reports the failure.
    finished.catch(() => {});
    screen.addEventListener('ended', notifyEnded, { once: true });

    recorder.start(RECORDING_CHUNK_MS);
    return {
      stop: () => {
        ended = true;
        if (recorder.state !== 'inactive') recorder.stop();
        return finished;
      },
      onEnded: (listener) => {
        endedListener = listener;
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}
