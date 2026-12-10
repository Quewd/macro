import { describe, expect, it } from 'vitest';
import { boundsChanged, browserBoundsFor } from './placement';

const shown = {
  connected: true,
  rect: { x: 420.4, y: 80.6, width: 700.2, height: 900 },
  pageHidden: false,
  covered: false,
  parked: false,
};

describe('browserBoundsFor', () => {
  it('lays the page over its split, on whole pixels', () => {
    expect(browserBoundsFor(shown)).toEqual({
      x: 420,
      y: 81,
      width: 700,
      height: 900,
    });
  });

  it.each([
    ['the split closed', { connected: false }],
    ['the window is hidden', { pageHidden: true }],
    ['a menu or dialog is open over it', { covered: true }],
    ['its desktop tab is in the background', { parked: true }],
    [
      'the split is parked in another tab',
      { rect: { x: 0, y: 0, width: 0, height: 0 } },
    ],
  ])('hides the page when %s', (_, change) => {
    expect(browserBoundsFor({ ...shown, ...change })).toBeUndefined();
  });
});

describe('boundsChanged', () => {
  const at = { x: 1, y: 2, width: 3, height: 4 };

  it('asks for a move only when the place changes', () => {
    expect(boundsChanged(at, { ...at })).toBe(false);
    expect(boundsChanged(at, { ...at, width: 5 })).toBe(true);
    expect(boundsChanged(undefined, at)).toBe(true);
    expect(boundsChanged(at, undefined)).toBe(true);
    expect(boundsChanged(undefined, undefined)).toBe(false);
  });
});
