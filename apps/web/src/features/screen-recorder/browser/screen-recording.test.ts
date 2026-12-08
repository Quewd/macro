import { describe, expect, it, vi } from 'vitest';

vi.mock('@channel/Call/desktop-screen-capture', () => ({}));
vi.mock('@channel/Call/ScreenSourcePicker', () => ({}));

import {
  type RecordingBrowser,
  RecordingUnsupportedError,
  startScreenRecording,
} from './screen-recording';

function fakeTrack(kind: 'audio' | 'video') {
  const target = new EventTarget();
  const track = {
    kind,
    stopped: false,
    readyState: 'live' as 'live' | 'ended',
    stop() {
      track.stopped = true;
    },
    addEventListener: target.addEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
  return track;
}
type FakeTrack = ReturnType<typeof fakeTrack>;
const asTrack = (track: FakeTrack) => track as unknown as MediaStreamTrack;

class FakeRecorder {
  state: 'inactive' | 'recording' = 'inactive';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: ((event: Event) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(
    readonly tracks: MediaStreamTrack[],
    readonly options: MediaRecorderOptions
  ) {}
  start() {
    this.state = 'recording';
  }
  emit(text: string) {
    this.ondataavailable?.({ data: new Blob([text]) });
  }
  stop() {
    this.state = 'inactive';
    // The browser hands over what is left, then reports the stop.
    this.emit('-end');
    this.onstop?.(new Event('stop'));
  }
  /** The encoder gives up by itself, part way through. */
  fail() {
    this.state = 'inactive';
    this.onerror?.();
  }
}

function setup(overrides: Partial<RecordingBrowser> = {}) {
  const screen = fakeTrack('video');
  const camera = fakeTrack('video');
  const microphone = fakeTrack('audio');
  const bubble = fakeTrack('video');
  const releaseBubble = vi.fn();
  const recorders: FakeRecorder[] = [];
  const deps: RecordingBrowser = {
    isTypeSupported: () => true,
    openScreen: vi.fn(async () => asTrack(screen)),
    getUserMedia: vi.fn(async (constraints: MediaStreamConstraints) => {
      const video = constraints.video ? [asTrack(camera)] : [];
      const audio = constraints.audio ? [asTrack(microphone)] : [];
      return {
        getVideoTracks: () => video,
        getAudioTracks: () => audio,
      } as unknown as MediaStream;
    }),
    compose: vi.fn(() => ({ track: asTrack(bubble), release: releaseBubble })),
    createRecorder: (tracks, options) => {
      const recorder = new FakeRecorder(tracks, options);
      recorders.push(recorder);
      return recorder as unknown as MediaRecorder;
    },
    now: () => new Date(2026, 11, 8, 9, 30, 0),
    ...overrides,
  };
  return { deps, screen, camera, microphone, bubble, releaseBubble, recorders };
}

describe('startScreenRecording', () => {
  it('hands back one file holding everything recorded, and lets go of the screen', async () => {
    const { deps, screen, recorders } = setup();
    const recording = await startScreenRecording(
      { microphone: false, camera: false },
      deps
    );
    const recorder = recorders[0];
    expect(recorder.tracks).toEqual([screen]);
    expect(recorder.state).toBe('recording');
    recorder.emit('first');
    recorder.emit('-second');

    const file = await recording?.stop();

    expect(file?.size).toBe('first-second-end'.length);
    expect(file?.name).toBe('Qapture 2026-12-08 09.30.00.mp4');
    expect(file?.type).toBe('video/mp4');
    expect(screen.stopped).toBe(true);
  });

  it('resolves the same file when stop is asked for twice', async () => {
    const { deps, recorders } = setup();
    const recording = await startScreenRecording(
      { microphone: false, camera: false },
      deps
    );
    recorders[0].emit('once');
    const [first, second] = await Promise.all([
      recording?.stop(),
      recording?.stop(),
    ]);
    expect(first).toBe(second);
  });

  it('records the camera bubble and the microphone when both are on', async () => {
    const {
      deps,
      screen,
      camera,
      microphone,
      bubble,
      releaseBubble,
      recorders,
    } = setup();
    const recording = await startScreenRecording(
      { microphone: true, camera: true },
      deps
    );
    expect(deps.compose).toHaveBeenCalledWith(screen, camera);
    expect(recorders[0].tracks).toEqual([bubble, microphone]);

    await recording?.stop();

    expect(releaseBubble).toHaveBeenCalled();
    expect([screen.stopped, camera.stopped, microphone.stopped]).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('starts nothing when the picker is dismissed', async () => {
    const { deps, recorders } = setup({ openScreen: async () => undefined });
    expect(
      await startScreenRecording({ microphone: true, camera: true }, deps)
    ).toBeUndefined();
    expect(deps.getUserMedia).not.toHaveBeenCalled();
    expect(recorders).toHaveLength(0);
  });

  it('stops sharing the screen when the microphone is refused', async () => {
    const refused = new Error('refused');
    const { deps, screen, recorders } = setup({
      getUserMedia: async () => {
        throw refused;
      },
    });
    await expect(
      startScreenRecording({ microphone: true, camera: false }, deps)
    ).rejects.toBe(refused);
    expect(screen.stopped).toBe(true);
    expect(recorders).toHaveLength(0);
  });

  it('says so when the browser cannot record video', async () => {
    const { deps } = setup({ isTypeSupported: () => false });
    await expect(
      startScreenRecording({ microphone: false, camera: false }, deps)
    ).rejects.toBeInstanceOf(RecordingUnsupportedError);
    expect(deps.openScreen).not.toHaveBeenCalled();
  });

  it('records WebM where MP4 is not available', async () => {
    const { deps, recorders } = setup({
      isTypeSupported: (type) => type.startsWith('video/webm'),
    });
    const recording = await startScreenRecording(
      { microphone: false, camera: false },
      deps
    );
    recorders[0].emit('x');
    expect((await recording?.stop())?.name.endsWith('.webm')).toBe(true);
  });

  it('tells the caller when sharing is ended from outside the app', async () => {
    const { deps, screen } = setup();
    const recording = await startScreenRecording(
      { microphone: false, camera: false },
      deps
    );
    const ended = vi.fn();
    recording?.onEnded(ended);
    screen.dispatchEvent(new Event('ended'));
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('keeps what was recorded when the recorder fails part way through', async () => {
    const { deps, screen, recorders } = setup();
    const recording = await startScreenRecording(
      { microphone: false, camera: false },
      deps
    );
    const ended = vi.fn();
    recording?.onEnded(ended);
    recorders[0].emit('before the failure');

    recorders[0].fail();

    expect(ended).toHaveBeenCalledTimes(1);
    expect(screen.stopped).toBe(true);
    const file = await recording?.stop();
    expect(file?.size).toBe('before the failure'.length);
  });

  it('reports an empty recording instead of saving nothing', async () => {
    const { deps, recorders } = setup();
    const recording = await startScreenRecording(
      { microphone: false, camera: false },
      deps
    );
    recorders[0].fail();
    await expect(recording?.stop()).rejects.toThrow(
      'Qapture recorded nothing.'
    );
  });

  it('starts nothing if the screen was unshared while the microphone was asked for', async () => {
    const { deps, screen, microphone, recorders } = setup();
    deps.getUserMedia = async () => {
      screen.readyState = 'ended';
      return {
        getVideoTracks: () => [],
        getAudioTracks: () => [asTrack(microphone)],
      } as unknown as MediaStream;
    };
    expect(
      await startScreenRecording({ microphone: true, camera: false }, deps)
    ).toBeUndefined();
    expect(recorders).toHaveLength(0);
    expect(microphone.stopped).toBe(true);
  });
});
