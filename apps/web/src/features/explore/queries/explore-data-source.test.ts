import { afterEach, describe, expect, it, vi } from 'vitest';
import { readExplore } from './explore-query';

// Explore is quewd.com's front door. Its catalog and portfolio are V2's own
// data now (v2-pages, 12-12): the page must fill without asking the old
// quewd.com app (or any server) for them.
describe('Explore data source', () => {
  afterEach(() => vi.restoreAllMocks());

  it('builds the whole page without a network request', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('network is off'));
    const result = await readExplore();
    expect(fetchSpy).not.toHaveBeenCalled();
    const content = result._unsafeUnwrap();
    expect(content.top).toHaveLength(6);
    expect(content.services).toHaveLength(6);
    expect(content.offers).toHaveLength(12);
    expect(content.offers.every((offer) => offer.priceCents)).toBe(true);
    expect(content.shorts.length).toBeGreaterThan(5);
    expect(content.content.length).toBeGreaterThan(5);
  });
});
