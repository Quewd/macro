import { describe, expect, it } from 'vitest';
import {
  shapeLevel,
  WAVE_BAR_WIDTH,
  WAVE_MIN_BAR,
  WAVE_PITCH,
  waveBars,
} from './wave';

describe('waveBars', () => {
  it('draws nothing before the first level', () => {
    expect(
      waveBars({ levels: [], width: 200, height: 36, progress: 1 })
    ).toEqual([]);
  });

  it('puts the newest bar at the right edge once it has slid in', () => {
    const bars = waveBars({
      levels: [0.2, 0.5],
      width: 200,
      height: 36,
      progress: 1,
    });
    expect(bars.at(-1)?.x).toBeCloseTo(200 - WAVE_BAR_WIDTH / 2);
    expect(bars.at(-2)?.x).toBeCloseTo(200 - WAVE_BAR_WIDTH / 2 - WAVE_PITCH);
  });

  it('slides the strip smoothly between levels instead of jumping', () => {
    const at = (progress: number) =>
      waveBars({ levels: [0.3, 0.3], width: 200, height: 36, progress })[0]
        ?.x ?? 0;
    expect(at(0)).toBeGreaterThan(at(0.5));
    expect(at(0.5)).toBeGreaterThan(at(1));
    expect(at(0) - at(1)).toBeCloseTo(WAVE_PITCH);
  });

  it('grows the newest bar in as it enters', () => {
    const newest = (progress: number) =>
      waveBars({ levels: [1], width: 200, height: 36, progress })[0]?.height;
    expect(newest(0)).toBe(WAVE_MIN_BAR);
    expect(newest(1)).toBeCloseTo(36);
  });

  it('keeps silence a dot and never draws past the strip', () => {
    const bars = waveBars({
      levels: Array<number>(500).fill(0),
      width: 120,
      height: 36,
      progress: 1,
    });
    expect(bars.length).toBeLessThanOrEqual(Math.ceil(120 / WAVE_PITCH) + 1);
    for (const bar of bars) {
      expect(bar.height).toBe(WAVE_MIN_BAR);
      expect(bar.x).toBeGreaterThanOrEqual(-WAVE_BAR_WIDTH);
    }
  });

  it('lifts quiet speech a little and keeps loud and soft apart', () => {
    expect(shapeLevel(0.1)).toBeGreaterThan(0.1);
    expect(shapeLevel(0.8) - shapeLevel(0.3)).toBeGreaterThan(0.4);
    expect(shapeLevel(5)).toBe(1);
    expect(shapeLevel(-1)).toBe(0);
  });
});
