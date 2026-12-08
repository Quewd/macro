import { format } from 'date-fns';
import { match } from 'ts-pattern';

/** A container the recorder can write and the review player can open. */
export type RecordingFormat = {
  /** What `MediaRecorder` is asked for. */
  mimeType: string;
  /** The saved file's type, without codecs. */
  fileType: string;
  extension: 'mp4' | 'webm';
};

/**
 * In order of preference. MP4 first: the file carries its length, so the
 * review player can scrub it and place comments on its timeline. A WebM from
 * `MediaRecorder` has no length until it has played through.
 */
export const RECORDING_FORMATS: readonly RecordingFormat[] = [
  {
    mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    fileType: 'video/mp4',
    extension: 'mp4',
  },
  { mimeType: 'video/mp4', fileType: 'video/mp4', extension: 'mp4' },
  {
    mimeType: 'video/webm;codecs=vp9,opus',
    fileType: 'video/webm',
    extension: 'webm',
  },
  { mimeType: 'video/webm', fileType: 'video/webm', extension: 'webm' },
];

/** The first format this browser can record, if any. */
export function pickRecordingFormat(
  isSupported: (mimeType: string) => boolean,
  formats: readonly RecordingFormat[] = RECORDING_FORMATS
): RecordingFormat | undefined {
  return formats.find((candidate) => isSupported(candidate.mimeType));
}

/** Sharp enough for text on a shared screen without filling memory. */
export const VIDEO_BITS_PER_SECOND = 2_500_000;
export const RECORDING_CHUNK_MS = 1000;
/** A recording is held in memory until it is saved, so it has an end. */
export const MAX_RECORDING_MS = 30 * 60 * 1000;

export function recordingFileName(
  startedAt: Date,
  recordingFormat: RecordingFormat
): string {
  return `Screen recording ${format(startedAt, 'yyyy-MM-dd HH.mm.ss')}.${recordingFormat.extension}`;
}

/** Minutes and seconds for the recording bar, e.g. `02:07`. */
export function formatElapsed(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export type RecorderState =
  | { phase: 'idle' }
  | { phase: 'starting' }
  | { phase: 'recording'; startedAt: number }
  | { phase: 'saving' }
  | { phase: 'failed'; message: string };

export type RecorderEvent =
  | { type: 'start' }
  | { type: 'started'; at: number }
  | { type: 'cancelled' }
  | { type: 'stop' }
  | { type: 'saved' }
  | { type: 'failed'; message: string }
  | { type: 'retry' }
  | { type: 'dismiss' };

/**
 * The recorder's steps. One recording at a time: an event that does not fit
 * the current step leaves it unchanged, so a second Start or a late Stop is
 * harmless.
 */
export function nextRecorderState(
  state: RecorderState,
  event: RecorderEvent
): RecorderState {
  const from = (allowed: RecorderState['phase'][], next: RecorderState) =>
    allowed.includes(state.phase) ? next : state;
  return match(event)
    .with({ type: 'start' }, () =>
      from(['idle', 'failed'], { phase: 'starting' })
    )
    .with({ type: 'started' }, ({ at }) =>
      from(['starting'], { phase: 'recording', startedAt: at })
    )
    .with({ type: 'cancelled' }, () => from(['starting'], { phase: 'idle' }))
    .with({ type: 'stop' }, () => from(['recording'], { phase: 'saving' }))
    .with({ type: 'saved' }, () => from(['saving'], { phase: 'idle' }))
    .with({ type: 'failed' }, ({ message }) =>
      from(['starting', 'recording', 'saving', 'failed'], {
        phase: 'failed',
        message,
      })
    )
    .with({ type: 'retry' }, () => from(['failed'], { phase: 'saving' }))
    .with({ type: 'dismiss' }, () => from(['failed'], { phase: 'idle' }))
    .exhaustive();
}

export type BubbleRect = { x: number; y: number; size: number };

/** Where the round camera picture sits on a frame: bottom left, inset. */
export function cameraBubbleRect(
  frameWidth: number,
  frameHeight: number
): BubbleRect {
  const shortSide = Math.min(frameWidth, frameHeight);
  const size = Math.round(shortSide * 0.22);
  const inset = Math.round(shortSide * 0.03);
  return { x: inset, y: frameHeight - size - inset, size };
}

/**
 * The square cut from the middle of a camera frame, so the bubble is never
 * stretched.
 */
export function centerSquare(
  width: number,
  height: number
): { x: number; y: number; size: number } {
  const size = Math.min(width, height);
  return { x: (width - size) / 2, y: (height - size) / 2, size };
}
