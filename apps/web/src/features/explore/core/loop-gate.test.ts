import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterPosters, POSTER_HEAD_START_MS, resetLoopGate } from './loop-gate';

describe('loops wait for the posters', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetLoopGate();
  });
  afterEach(() => vi.useRealTimers());

  it('holds the first loop back, then starts it', () => {
    const start = vi.fn();
    let clock = 0;
    afterPosters(start, () => clock);
    expect(start).not.toHaveBeenCalled();
    clock = POSTER_HEAD_START_MS;
    vi.advanceTimersByTime(POSTER_HEAD_START_MS);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('starts at once after the gate has opened', () => {
    const start = vi.fn();
    afterPosters(
      () => undefined,
      () => 0
    );
    afterPosters(start, () => POSTER_HEAD_START_MS + 10);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('a tile that leaves cancels its pending start', () => {
    const start = vi.fn();
    const cancel = afterPosters(start, () => 0);
    cancel();
    vi.advanceTimersByTime(POSTER_HEAD_START_MS * 2);
    expect(start).not.toHaveBeenCalled();
  });
});
