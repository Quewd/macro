import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function tile(ratio = 1) {
  return { ratio, start: vi.fn(), stop: vi.fn() };
}

describe('loop budget', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
  });
  afterEach(() => vi.useRealTimers());

  it('holds every loop back until the posters have had their turn', async () => {
    const { requestLoopSlot } = await import('./loop-budget');
    const a = tile();
    requestLoopSlot(Symbol('a'), a);
    expect(a.start).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1499);
    expect(a.start).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(a.start).toHaveBeenCalledTimes(1);
  });

  it('after the hold, grants slots at once and caps what streams', async () => {
    const { requestLoopSlot } = await import('./loop-budget');
    requestLoopSlot(Symbol('first'), tile());
    vi.advanceTimersByTime(1500);
    const tiles = Array.from({ length: 8 }, () => tile(0.5));
    for (const t of tiles) requestLoopSlot(Symbol('t'), t);
    expect(tiles.filter((t) => t.start.mock.calls.length > 0)).toHaveLength(5);
  });

  it('gives a freed slot to the most visible waiting tile', async () => {
    const { requestLoopSlot, releaseLoopSlot } = await import('./loop-budget');
    const ids = Array.from({ length: 6 }, () => Symbol('t'));
    for (const id of ids) requestLoopSlot(id, tile(0.5));
    vi.advanceTimersByTime(1500);
    const low = tile(0.1);
    const high = tile(0.4);
    requestLoopSlot(Symbol('low'), low);
    requestLoopSlot(Symbol('high'), high);
    releaseLoopSlot(ids[0] as symbol);
    expect(high.start).toHaveBeenCalledTimes(1);
    expect(low.start).not.toHaveBeenCalled();
  });
});
