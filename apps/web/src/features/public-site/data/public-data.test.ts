import { describe, expect, it } from 'vitest';
import { exploreContent } from '../../explore/core/explore-model';
import { mediaSubject } from '../core/media-tokens';
import { loadPublicCatalog, loadPublicPortfolio } from './public-data';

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

  // The bundle holds no live signature; every media address waits for one
  // from V2's image proxy service, and that service signs exactly these.
  it('ships every media address unsigned, each one in the signer list', async () => {
    const subjects = new Set<string>(
      (
        await import(
          '../../../../../../services/image_proxy_service/data/explore-media-subjects.json'
        )
      ).default
    );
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
    const addresses = tiles
      .flatMap((tile) => [tile.media.src, tile.media.poster])
      .filter((url) => url.startsWith('https://'));
    expect(addresses.length).toBeGreaterThan(30);
    for (const url of addresses) {
      expect(url).not.toMatch(/guest\./);
      expect(subjects.has(mediaSubject(url) ?? '')).toBe(true);
    }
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
