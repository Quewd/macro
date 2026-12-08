import { type Accessor, createSignal } from 'solid-js';
import type {
  RecordingOptions,
  ScreenRecording,
} from '../browser/screen-recording';
import {
  MAX_RECORDING_MS,
  nextRecorderState,
  type RecorderEvent,
  type RecorderState,
} from '../core/recording';

/** What the recorder needs from outside; replaced in tests. */
export type ScreenRecorderHost = {
  startRecording: (
    options: RecordingOptions
  ) => Promise<ScreenRecording | undefined>;
  /** Saves the file and opens it; rejects with a message for the user. */
  save: (file: File) => Promise<void>;
  /** Why starting failed, in words for the user. */
  describeStartError: (error: unknown) => string;
  now: () => number;
  /** Calls back about twice a second; returns how to stop. */
  everyTick: (tick: () => void) => () => void;
};

export type ScreenRecorder = {
  state: Accessor<RecorderState>;
  elapsedMs: Accessor<number>;
  /** Whether a finished recording is waiting to be saved again. */
  canRetry: Accessor<boolean>;
  start: (options: RecordingOptions) => Promise<void>;
  stop: () => Promise<void>;
  retry: () => Promise<void>;
  dismiss: () => void;
};

/**
 * One recorder for the app: pick a screen, record, save to Assets, open it.
 * A finished file is kept until it is saved or dismissed, so a failed upload
 * can be tried again without recording again.
 */
export function createScreenRecorder(host: ScreenRecorderHost): ScreenRecorder {
  const [state, setState] = createSignal<RecorderState>({ phase: 'idle' });
  const [elapsedMs, setElapsedMs] = createSignal(0);
  const [unsaved, setUnsaved] = createSignal<File>();
  let recording: ScreenRecording | undefined;
  let stopTicking: (() => void) | undefined;

  const send = (event: RecorderEvent) =>
    setState((current) => nextRecorderState(current, event));

  const save = async (file: File) => {
    try {
      await host.save(file);
      setUnsaved(undefined);
      send({ type: 'saved' });
    } catch (error) {
      send({
        type: 'failed',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const stop = async () => {
    if (state().phase !== 'recording' || !recording) return;
    const finished = recording;
    recording = undefined;
    stopTicking?.();
    send({ type: 'stop' });
    let file: File;
    try {
      file = await finished.stop();
    } catch (error) {
      send({
        type: 'failed',
        message: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    setUnsaved(() => file);
    await save(file);
  };

  const start = async (options: RecordingOptions) => {
    const phase = state().phase;
    if (phase !== 'idle' && phase !== 'failed') return;
    setUnsaved(undefined);
    send({ type: 'start' });
    try {
      recording = await host.startRecording(options);
    } catch (error) {
      send({ type: 'failed', message: host.describeStartError(error) });
      return;
    }
    if (!recording) {
      send({ type: 'cancelled' });
      return;
    }
    const startedAt = host.now();
    setElapsedMs(0);
    send({ type: 'started', at: startedAt });
    recording.onEnded(() => {
      void stop();
    });
    stopTicking = host.everyTick(() => {
      const elapsed = host.now() - startedAt;
      setElapsedMs(elapsed);
      if (elapsed >= MAX_RECORDING_MS) void stop();
    });
  };

  const retry = async () => {
    const file = unsaved();
    if (state().phase !== 'failed' || !file) return;
    send({ type: 'retry' });
    await save(file);
  };

  const dismiss = () => {
    setUnsaved(undefined);
    send({ type: 'dismiss' });
  };

  return {
    state,
    elapsedMs,
    canRetry: () => unsaved() !== undefined,
    start,
    stop,
    retry,
    dismiss,
  };
}
