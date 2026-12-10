import { afterEach, describe, expect, it, vi } from 'vitest';
import { smoothScroll } from './scrollBehavior';

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reduce && query === '(prefers-reduced-motion: reduce)',
      media: query,
    }))
  );
}

describe('smoothScroll', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('scrolls smoothly by default', () => {
    stubReducedMotion(false);
    expect(smoothScroll()).toBe('smooth');
  });

  it('jumps when reduced motion is on', () => {
    stubReducedMotion(true);
    expect(smoothScroll()).toBe('auto');
  });
});
