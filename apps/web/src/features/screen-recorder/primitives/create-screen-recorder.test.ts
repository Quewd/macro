import { createRoot } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import type { ScreenRecording } from '../browser/screen-recording';
import { MAX_RECORDING_MS } from '../core/recording';
import {
  createScreenRecorder,
  type ScreenRecorderHost,
} from './create-screen-recorder';

vi.mock('../browser/screen-recording', () => ({}));

function setup(overrides: Partial<ScreenRecorderHost> = {}) {
  const file = new File(['video'], 'Screen recording.mp4');
  let screenEnded: (() => void) | undefined;
  let tick: (() => void) | undefined;
  const clock = { now: 1000 };
  const session: ScreenRecording = {
    stop: vi.fn(async () => file),
    onScreenEnded: (listener) => {
      screenEnded = listener;
    },
  };
  const stopTicking = vi.fn();
  const host: ScreenRecorderHost = {
    startRecording: vi.fn(async () => session),
    save: vi.fn(async () => {}),
    describeStartError: () => 'Could not start',
    now: () => clock.now,
    everyTick: (callback) => {
      tick = callback;
      return stopTicking;
    },
    ...overrides,
  };
  const recorder = createRoot(() => createScreenRecorder(host));
  return {
    recorder,
    host,
    file,
    session,
    clock,
    stopTicking,
    endScreen: () => screenEnded?.(),
    tick: () => tick?.(),
  };
}
const options = { microphone: true, camera: false };

describe('createScreenRecorder', () => {
  it('saves the finished file once and returns to idle', async () => {
    const { recorder, host, file, stopTicking } = setup();
    await recorder.start(options);
    expect(recorder.state().phase).toBe('recording');

    await recorder.stop();

    expect(host.save).toHaveBeenCalledTimes(1);
    expect(host.save).toHaveBeenCalledWith(file);
    expect(recorder.state()).toEqual({ phase: 'idle' });
    expect(recorder.canRetry()).toBe(false);
    expect(stopTicking).toHaveBeenCalled();
  });

  it('keeps the file when saving fails, and saves it on retry without recording again', async () => {
    const save = vi
      .fn<(file: File) => Promise<void>>()
      .mockRejectedValueOnce(new Error('Upload failed'))
      .mockResolvedValueOnce();
    const { recorder, host, file } = setup({ save });
    await recorder.start(options);
    await recorder.stop();
    expect(recorder.state()).toEqual({
      phase: 'failed',
      message: 'Upload failed',
    });
    expect(recorder.canRetry()).toBe(true);

    await recorder.retry();

    expect(save).toHaveBeenLastCalledWith(file);
    expect(host.startRecording).toHaveBeenCalledTimes(1);
    expect(recorder.state()).toEqual({ phase: 'idle' });
  });

  it('drops the kept file when the failure is dismissed', async () => {
    const { recorder } = setup({
      save: async () => {
        throw new Error('Upload failed');
      },
    });
    await recorder.start(options);
    await recorder.stop();
    recorder.dismiss();
    expect(recorder.state()).toEqual({ phase: 'idle' });
    expect(recorder.canRetry()).toBe(false);
  });

  it('goes back to idle when the picker is dismissed', async () => {
    const { recorder, host } = setup({ startRecording: async () => undefined });
    await recorder.start(options);
    expect(recorder.state()).toEqual({ phase: 'idle' });
    expect(host.save).not.toHaveBeenCalled();
  });

  it('shows why starting failed, with nothing to retry', async () => {
    const { recorder } = setup({
      startRecording: async () => {
        throw new Error('refused');
      },
    });
    await recorder.start(options);
    expect(recorder.state()).toEqual({
      phase: 'failed',
      message: 'Could not start',
    });
    expect(recorder.canRetry()).toBe(false);
  });

  it('does not start a second recording while one is running', async () => {
    const { recorder, host } = setup();
    await recorder.start(options);
    await recorder.start(options);
    expect(host.startRecording).toHaveBeenCalledTimes(1);
  });

  it('saves when sharing is ended from outside the app', async () => {
    const { recorder, host, endScreen } = setup();
    await recorder.start(options);
    endScreen();
    await vi.waitFor(() => expect(host.save).toHaveBeenCalledTimes(1));
  });

  it('counts the time and stops by itself at the limit', async () => {
    const { recorder, host, clock, tick } = setup();
    await recorder.start(options);
    clock.now += 65_000;
    tick();
    expect(recorder.elapsedMs()).toBe(65_000);
    expect(host.save).not.toHaveBeenCalled();

    clock.now += MAX_RECORDING_MS;
    tick();
    await vi.waitFor(() => expect(host.save).toHaveBeenCalledTimes(1));
  });
});
