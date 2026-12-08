import { describe, expect, it } from 'vitest';
import {
  cameraBubbleRect,
  centerSquare,
  formatElapsed,
  nextRecorderState,
  pickRecordingFormat,
  type RecorderEvent,
  type RecorderState,
  recordingFileName,
} from './recording';

describe('pickRecordingFormat', () => {
  it('records MP4 when the browser can, so the saved file has a length', () => {
    expect(pickRecordingFormat(() => true)?.extension).toBe('mp4');
  });

  it('falls back to WebM where MP4 cannot be recorded', () => {
    const picked = pickRecordingFormat((type) => type.startsWith('video/webm'));
    expect(picked?.extension).toBe('webm');
    expect(picked?.fileType).toBe('video/webm');
  });

  it('reports nothing when the browser records neither', () => {
    expect(pickRecordingFormat(() => false)).toBeUndefined();
  });
});

describe('recordingFileName', () => {
  it('names the file by when it started, with the format extension', () => {
    const picked = pickRecordingFormat(() => true);
    if (!picked) throw new Error('no format');
    expect(recordingFileName(new Date(2026, 11, 8, 14, 5, 9), picked)).toBe(
      'Screen recording 2026-12-08 14.05.09.mp4'
    );
  });
});

describe('formatElapsed', () => {
  it('shows minutes and seconds', () => {
    expect(formatElapsed(0)).toBe('00:00');
    expect(formatElapsed(127_900)).toBe('02:07');
    expect(formatElapsed(-5)).toBe('00:00');
  });
});

describe('nextRecorderState', () => {
  const run = (
    events: RecorderEvent[],
    from: RecorderState = { phase: 'idle' }
  ) => events.reduce(nextRecorderState, from);

  it('goes from idle through recording and saving back to idle', () => {
    expect(run([{ type: 'start' }]).phase).toBe('starting');
    expect(run([{ type: 'start' }, { type: 'started', at: 10 }])).toEqual({
      phase: 'recording',
      startedAt: 10,
    });
    expect(
      run([
        { type: 'start' },
        { type: 'started', at: 10 },
        { type: 'stop' },
        { type: 'saved' },
      ])
    ).toEqual({ phase: 'idle' });
  });

  it('keeps one recording: a second start changes nothing', () => {
    const recording = run([{ type: 'start' }, { type: 'started', at: 10 }]);
    expect(nextRecorderState(recording, { type: 'start' })).toBe(recording);
    expect(nextRecorderState({ phase: 'saving' }, { type: 'start' })).toEqual({
      phase: 'saving',
    });
  });

  it('ignores stop unless it is recording', () => {
    expect(run([{ type: 'stop' }])).toEqual({ phase: 'idle' });
    expect(run([{ type: 'start' }, { type: 'stop' }]).phase).toBe('starting');
  });

  it('returns to idle when the picker is dismissed', () => {
    expect(run([{ type: 'start' }, { type: 'cancelled' }])).toEqual({
      phase: 'idle',
    });
  });

  it('holds a failure until it is dismissed, and can start again from it', () => {
    const failed = run([
      { type: 'start' },
      { type: 'started', at: 1 },
      { type: 'stop' },
      { type: 'failed', message: 'Upload failed' },
    ]);
    expect(failed).toEqual({ phase: 'failed', message: 'Upload failed' });
    expect(nextRecorderState(failed, { type: 'dismiss' })).toEqual({
      phase: 'idle',
    });
    expect(nextRecorderState(failed, { type: 'start' }).phase).toBe('starting');
    expect(nextRecorderState(failed, { type: 'retry' })).toEqual({
      phase: 'saving',
    });
    expect(nextRecorderState({ phase: 'idle' }, { type: 'retry' })).toEqual({
      phase: 'idle',
    });
  });
});

describe('camera bubble geometry', () => {
  it('sits inside the frame at the bottom left', () => {
    const rect = cameraBubbleRect(1920, 1080);
    expect(rect.x).toBeGreaterThan(0);
    expect(rect.y + rect.size).toBeLessThan(1080);
    expect(rect.x + rect.size).toBeLessThan(1920 / 2);
  });

  it('stays inside a tall window too', () => {
    const rect = cameraBubbleRect(600, 1400);
    expect(rect.x + rect.size).toBeLessThan(600);
    expect(rect.y).toBeGreaterThan(1400 / 2);
  });

  it('cuts a centred square from a wide camera frame', () => {
    expect(centerSquare(1280, 720)).toEqual({ x: 280, y: 0, size: 720 });
  });
});
