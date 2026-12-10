import { describe, expect, it } from 'vitest';
import {
  type ActiveRipple,
  bucketCells,
  centreFade,
  columnFades,
  computeLevels,
  GLOW_ALPHA,
  glowBand,
  levelAlpha,
  levelForValue,
  PITCH,
  POINTER_RADIUS,
  pointerGlow,
  rippleGlow,
  valueNoise3,
} from './backdrop-field';

describe('valueNoise3', () => {
  it('stays within 0..1 and is deterministic', () => {
    for (let i = 0; i < 200; i++) {
      const v = valueNoise3(i * 0.37, i * 0.11, i * 0.05);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(valueNoise3(i * 0.37, i * 0.11, i * 0.05)).toBe(v);
    }
  });
});

describe('centreFade', () => {
  it('is almost empty behind the centre column and full at the edges', () => {
    expect(centreFade(0.47)).toBeCloseTo(0.04, 2);
    expect(centreFade(0)).toBe(1);
    expect(centreFade(1)).toBe(1);
    expect(centreFade(0.2)).toBeGreaterThan(centreFade(0.35));
  });
});

describe('computeLevels', () => {
  const cols = 120;
  const rows = 60;
  const fades = columnFades(cols, cols * PITCH);
  const levels = new Uint8Array(cols * rows);
  computeLevels(levels, cols, rows, fades, 3, 0);

  it('keeps the centre band far emptier than the edges', () => {
    const lit = (from: number, to: number) => {
      let n = 0;
      for (let r = 0; r < rows; r++)
        for (let c = from; c < to; c++) if (levels[r * cols + c] > 0) n++;
      return n / (rows * (to - from));
    };
    expect(lit(50, 62)).toBeLessThan(lit(0, 12) * 0.6);
    expect(lit(0, 12)).toBeGreaterThan(0.3);
  });

  it('drifts: a later moment gives a different field', () => {
    const later = new Uint8Array(cols * rows);
    computeLevels(later, cols, rows, fades, 40, 0);
    expect(later).not.toEqual(levels);
  });

  it('only produces levels 0..7', () => {
    expect(Math.max(...levels)).toBeLessThanOrEqual(7);
    expect(levelForValue(0.1)).toBe(0);
    expect(levelForValue(0.95)).toBe(7);
  });
});

describe('pointerGlow', () => {
  it('peaks under the pointer, fades to nothing at the radius, and scales with strength', () => {
    expect(pointerGlow(0, 0, 1)).toBe(1);
    expect(pointerGlow(POINTER_RADIUS, 0, 1)).toBe(0);
    expect(pointerGlow(60, 0, 1)).toBeGreaterThan(pointerGlow(160, 0, 1));
    expect(pointerGlow(0, 0, 0.5)).toBe(0.5);
    expect(pointerGlow(0, 0, 0)).toBe(0);
  });
});

describe('rippleGlow', () => {
  const ring: ActiveRipple = {
    left: 100,
    right: 200,
    top: 100,
    bottom: 140,
    radius: 120,
    strength: 1,
  };
  it('lights a band at the ring radius from the button edge, not inside or far outside', () => {
    expect(rippleGlow(200 + 120, 120, ring)).toBeGreaterThan(0.9);
    expect(rippleGlow(150, 120, ring)).toBe(0);
    expect(rippleGlow(200 + 120 + 200, 120, ring)).toBe(0);
  });
  it('wraps around the corners of the button', () => {
    const d = Math.hypot(30, 30);
    const r = { ...ring, radius: d };
    expect(rippleGlow(230, 170, r)).toBeGreaterThan(0.9);
  });
});

describe('glowBand', () => {
  it('ignores faint glow and brightens with strength', () => {
    expect(glowBand(0.01, 3)).toBe(-1);
    expect(glowBand(0.5, 3)).toBeLessThan(glowBand(1, 3));
  });
  it('never replaces a grey cell with a blue that is fainter than it', () => {
    for (let level = 0; level <= 7; level++) {
      const band = glowBand(0.1, level);
      if (band >= 0)
        expect(GLOW_ALPHA[band]).toBeGreaterThan(levelAlpha(level));
    }
  });
  it('lights empty cells less than grey cells at the same glow', () => {
    expect(glowBand(0.5, 0)).toBeLessThanOrEqual(glowBand(0.5, 4));
  });
});

describe('bucketCells', () => {
  const cols = 80;
  const rows = 50;
  const levels = new Uint8Array(cols * rows).fill(3);
  const base = { levels, cols, rows, offset: 0 } as const;

  it('puts every grey cell in its level bucket when nothing is active', () => {
    const buckets = bucketCells({ ...base, pointer: null, ripples: [] });
    expect(buckets[3].length).toBe(cols * rows * 2);
    expect(buckets.slice(8).every((b) => b.length === 0)).toBe(true);
  });

  it('turns cells near the pointer blue and leaves far cells grey', () => {
    const buckets = bucketCells({
      ...base,
      pointer: { x: 40 * PITCH, y: 25 * PITCH, strength: 1 },
      ripples: [],
    });
    const blue = buckets.slice(8).reduce((n, b) => n + b.length / 2, 0);
    expect(blue).toBeGreaterThan(20);
    expect(blue).toBeLessThan(cols * rows);
    expect(buckets[3].length / 2 + blue).toBe(cols * rows);
  });

  it('shifts rows up by the scroll offset', () => {
    const buckets = bucketCells({
      ...base,
      offset: 5,
      pointer: null,
      ripples: [],
    });
    expect(buckets[3][1]).toBe(-5);
  });
});
