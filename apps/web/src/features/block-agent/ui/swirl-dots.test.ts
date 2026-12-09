import { describe, expect, it } from 'vitest';
import { SWIRL_DOTS, SWIRL_ROWS, TWINKLE_MS } from './swirl-dots';

describe('swirl dots', () => {
  it('keeps the badge corner empty, so the mark has no badge dot', () => {
    const inBadgeCorner = SWIRL_DOTS.filter((dot) => dot.x > 11 && dot.y > 11);
    expect(inBadgeCorner).toEqual([]);
  });

  it('puts every dot inside the square matrix', () => {
    const size = SWIRL_ROWS.length;
    for (const dot of SWIRL_DOTS) {
      expect(dot.x).toBeGreaterThan(0);
      expect(dot.x).toBeLessThan(size);
      expect(dot.y).toBeGreaterThan(0);
      expect(dot.y).toBeLessThan(size);
    }
  });

  it('starts every dot at its own point in one twinkle cycle', () => {
    const delays = SWIRL_DOTS.map((dot) => dot.delayMs);
    expect(new Set(delays).size).toBe(delays.length);
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...delays)).toBeLessThan(TWINKLE_MS);
  });
});
