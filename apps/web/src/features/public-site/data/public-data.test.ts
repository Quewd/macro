import { describe, expect, it } from 'vitest';
import { mediaToken } from '../../../../scripts/quewd-public-data';
import { exploreContent } from '../../explore/core/explore-model';
import { loadPublicCatalog, loadPublicPortfolio } from './public-data';

const DAY_MS = 24 * 3600 * 1000;

describe("V2's copy of the public catalog and portfolio", () => {
  it('has the catalog and portfolio Explore is built from', async () => {
    const portfolio = await loadPublicPortfolio();
    const catalog = await loadPublicCatalog();
    expect(portfolio.length).toBeGreaterThan(50);
    expect(catalog.length).toBeGreaterThanOrEqual(10);
    expect(new Set(portfolio.map((item) => item.slug)).size).toBe(
      portfolio.length
    );
  });

  // The media addresses are signed and expire. Explore's tiles must keep
  // playing: refresh with `bun scripts/quewd-public-data.ts resign` (needs
  // EXPLORE_MEDIA_CDN_SIGNING_KEY) before this fails.
  it('keeps every address Explore shows valid for 14 more days', async () => {
    const content = exploreContent(
      await loadPublicPortfolio(),
      await loadPublicCatalog()
    );
    const tiles = [
      ...content.top,
      ...content.services,
      ...content.shorts,
      ...content.content,
    ];
    const addresses = tiles.flatMap((tile) => [
      tile.media.src,
      tile.media.poster,
    ]);
    expect(addresses.length).toBeGreaterThan(30);
    const soonest = Math.min(
      ...addresses.map((url) => (mediaToken(url)?.exp ?? Infinity) * 1000)
    );
    expect(new Date(soonest).toISOString()).toBe(
      new Date(Math.max(soonest, Date.now() + 14 * DAY_MS)).toISOString()
    );
  });
});

describe('service poster art', () => {
  it('ships every offer poster and avatar in V2, none from quewd.com', async () => {
    const { offerPosters } = await import('../../explore/core/explore-model');
    const posters = offerPosters(await loadPublicCatalog());
    expect(posters).toHaveLength(12);
    for (const poster of posters) {
      expect(poster.art, poster.key).toMatch(/\.webp$/);
      expect(poster.art, poster.key).not.toContain('quewd.com');
      expect(poster.avatar, poster.key).toMatch(
        /avatar-(eric|cherish).*\.webp$/
      );
    }
  });
});
