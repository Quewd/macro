import { createRoot } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { createViewFilterOpener } from './view-filter-opener';

describe('menuHasFilter', () => {
  it('is set while a View options menu offers Filter, and clears when it goes', () => {
    const opener = createViewFilterOpener();
    expect(opener.menuHasFilter()).toBe(false);
    const dispose = createRoot((dispose) => {
      opener.registerMenuFilter();
      return dispose;
    });
    expect(opener.menuHasFilter()).toBe(true);
    dispose();
    expect(opener.menuHasFilter()).toBe(false);
  });
});
