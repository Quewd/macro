import { describe, expect, it } from 'vitest';
import sample from './explore-live-sample.json';
import {
  type CatalogProduct,
  exploreContent,
  formatUsd,
  groupOf,
  loopOf,
  type PortfolioItem,
  portfolioGroupTiles,
  STUDIO_HREF,
  serviceTiles,
  TOP_ROW_SERVICES,
  topRowTiles,
  type VideoTile,
} from './explore-model';

/** quewd.com's public catalog and portfolio (scope=all) as read on 2026-12-11 (signatures removed). */
const PORTFOLIO = sample.portfolio as PortfolioItem[];
const CATALOG = sample.catalog as CatalogProduct[];

/** One of V2's own public pages (portfolio, service listings), opened in place. */
const isSitePage = (href: string) =>
  /^\/(portfolio|services\/reelroom\/[a-z0-9-]+)(\?|$)/.test(href);

const item = (over: Partial<PortfolioItem>): PortfolioItem => ({
  id: over.slug ?? 'id',
  slug: 'slug',
  title: 'Title',
  width: 1920,
  height: 1080,
  posterUrl: 'https://cdn.example/poster.jpg',
  loopUrl: 'https://cdn.example/loop-720.mp4',
  ...over,
});

describe('Explore: every tile plays a real video and goes somewhere (must not break)', () => {
  const content = exploreContent(PORTFOLIO, CATALOG);
  const videoTiles: VideoTile[] = [
    ...content.top,
    ...content.services,
    ...content.shorts,
    ...content.content,
  ];

  it('fills every video section from the live feed', () => {
    expect(content.top).toHaveLength(6);
    expect(content.services).toHaveLength(6);
    expect(content.shorts).toHaveLength(15);
    expect(content.content.length).toBeGreaterThanOrEqual(12);
    expect(content.offers).toHaveLength(12);
  });

  it('gives each video tile a loop, a poster and a V2 page', () => {
    for (const tile of videoTiles) {
      expect(tile.media.src, tile.key).toMatch(/^https:\/\/.+\.mp4$/);
      expect(tile.media.poster, tile.key).toMatch(/^https:\/\//);
      expect(isSitePage(tile.href), tile.href).toBe(true);
    }
  });

  it('gives every offer poster its art, a price and its live gig', () => {
    for (const poster of content.offers) {
      expect(poster.art).toMatch(/\.webp$/); // V2's own copy, not quewd.com
      expect(isSitePage(poster.href), poster.href).toBe(true);
      expect(poster.href).toContain('/services/reelroom/');
      expect(poster.priceCents).toBe(15000);
    }
  });

  it('never shows one video twice across the top row and the service tiles', () => {
    const keys = [...content.top, ...content.services].map((t) => t.media.src);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('top row', () => {
  it('shows the configured flagship videos in the configured order', () => {
    const tiles = topRowTiles(PORTFOLIO);
    expect(tiles.map((t) => t.service)).toEqual(
      TOP_ROW_SERVICES.map((s) => s.service)
    );
    expect(tiles[0]?.client).toBe('Voltana Charging');
    for (const [index, tile] of tiles.entries())
      expect(tile.href).toMatch(
        new RegExp(
          `^/portfolio\\?video=${TOP_ROW_SERVICES[index]!.slug}&group=(shorts|content)$`
        )
      );
  });

  it('falls back to the first video of the service kind and never leaves a hole', () => {
    const tiles = topRowTiles([
      item({ slug: 'shipforce-ugc-ad-pool', id: 'a' }),
      item({ slug: 'no-video', id: 'b', loopUrl: null }),
    ]);
    expect(tiles.map((t) => t.service)).toEqual(['ugc']);
  });

  it('plays a 1080p-or-better file in its big cards', () => {
    const big = item({
      loopUrl: 'https://cdn.example/720.mp4',
      loopFhdUrl: 'https://cdn.example/1080.mp4',
    });
    expect(loopOf(big, { large: true })).toBe('https://cdn.example/1080.mp4');
    expect(loopOf(big)).toBe('https://cdn.example/720.mp4');
  });
});

describe('service tiles', () => {
  it('opens each service offer and Editing on its V2 listing', () => {
    const tiles = serviceTiles(PORTFOLIO, CATALOG);
    expect(tiles.map((t) => t.key)).toEqual([
      'ugc',
      'ads',
      'spokesperson',
      'vsls',
      'organic',
      'editing',
    ]);
    expect(tiles[0]?.href).toBe('/services/reelroom/actors-offer');
    expect(tiles[5]?.href).toBe(STUDIO_HREF);
    expect(tiles.map((t) => t.priceCents)).toEqual([
      15000,
      15000,
      15000,
      15000,
      15000,
      null,
    ]);
  });

  it('leaves a service out when the feed has no piece for it', () => {
    expect(serviceTiles([], CATALOG)).toEqual([]);
  });
});

describe('portfolio groups', () => {
  it('puts tall work in shorts and wide work in content, square in neither', () => {
    expect(groupOf({ width: 1080, height: 1920 })).toBe('shorts');
    expect(groupOf({ width: 1920, height: 1080 })).toBe('content');
    expect(groupOf({ width: 1080, height: 1080 })).toBeNull();
  });

  it('opens the video in the live viewer and skips items without a poster', () => {
    const tiles = portfolioGroupTiles(
      [
        item({ slug: 'a', id: 'a' }),
        item({ slug: 'b', id: 'b', posterUrl: null }),
      ],
      'content'
    );
    expect(tiles.map((t) => t.href)).toEqual([
      '/portfolio?video=a&group=content',
    ]);
  });
});

describe('offers', () => {
  it('formats prices in whole dollars', () => {
    expect(formatUsd(15000)).toBe('$150');
    expect(formatUsd(15050)).toBe('$150.50');
  });
});
