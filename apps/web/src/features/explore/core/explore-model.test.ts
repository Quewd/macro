import { describe, expect, it } from 'vitest';
import sample from './explore-live-sample.json';
import {
  ASK_PROMPTS,
  type CatalogProduct,
  exploreContent,
  formatUsd,
  groupOf,
  loopOf,
  type PortfolioItem,
  portfolioGroupTiles,
  QUEWD_ORIGIN,
  serviceTiles,
  TOP_ROW_SERVICES,
  topRowTiles,
  type VideoTile,
} from './explore-model';

/** quewd.com's public catalog and portfolio (scope=all) as read on 2026-12-11 (signatures removed). */
const PORTFOLIO = sample.portfolio as PortfolioItem[];
const CATALOG = sample.catalog as CatalogProduct[];

const isLiveUrl = (href: string) => {
  const url = new URL(href);
  return url.origin === QUEWD_ORIGIN && url.pathname.length > 1;
};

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

  it('gives each video tile a loop, a poster and a live quewd.com link', () => {
    for (const tile of videoTiles) {
      expect(tile.media.src, tile.key).toMatch(/^https:\/\/.+\.mp4$/);
      expect(tile.media.poster, tile.key).toMatch(/^https:\/\//);
      expect(tile.action.kind).toBe('link');
      if (tile.action.kind === 'link')
        expect(isLiveUrl(tile.action.href), tile.action.href).toBe(true);
    }
  });

  it('gives every offer poster live art, a price and its live gig', () => {
    for (const poster of content.offers) {
      expect(isLiveUrl(poster.art)).toBe(true);
      expect(isLiveUrl(poster.href)).toBe(true);
      expect(poster.href).toContain('/services/reelroom/');
      expect(poster.price).toBe('from $150');
    }
  });

  it('never shows one video twice across the top row and the service tiles', () => {
    const keys = [...content.top, ...content.services].map((t) => t.media.src);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('gives every Ask prompt words to send', () => {
    expect(ASK_PROMPTS).toHaveLength(8);
    for (const prompt of ASK_PROMPTS) expect(prompt.prompt.trim()).not.toBe('');
  });
});

describe('top row', () => {
  it('shows the configured flagship videos in the configured order', () => {
    const tiles = topRowTiles(PORTFOLIO);
    expect(tiles.map((t) => t.title)).toEqual(
      TOP_ROW_SERVICES.map((s) => s.label)
    );
    expect(tiles[0]?.subtitle).toBe('Voltana Charging');
    for (const [index, tile] of tiles.entries())
      expect(tile.action).toEqual({
        kind: 'link',
        href: `${QUEWD_ORIGIN}/portfolio?video=${TOP_ROW_SERVICES[index]!.slug}&from=explore`,
      });
  });

  it('falls back to the first video of the service kind and never leaves a hole', () => {
    const tiles = topRowTiles([
      item({ slug: 'shipforce-ugc-ad-pool', id: 'a' }),
      item({ slug: 'no-video', id: 'b', loopUrl: null }),
    ]);
    expect(tiles.map((t) => t.title)).toEqual(['UGC']);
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
  it('opens each service offer on quewd.com and Editing in Studio', () => {
    const tiles = serviceTiles(PORTFOLIO, CATALOG);
    expect(tiles.map((t) => t.title)).toEqual([
      'UGC',
      'Ads',
      'Spokesperson',
      'VSLs',
      'Organic',
      'Editing',
    ]);
    expect(tiles[0]?.action).toEqual({
      kind: 'link',
      href: `${QUEWD_ORIGIN}/actors/offer?type=ugc`,
    });
    expect(tiles[5]?.action).toEqual({
      kind: 'link',
      href: `${QUEWD_ORIGIN}/studio`,
    });
    expect(tiles.map((t) => t.price)).toEqual([
      'from $150',
      'from $150',
      'from $150',
      'from $150',
      'from $150',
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

  it('opens Recreate for the video and skips items without a poster', () => {
    const tiles = portfolioGroupTiles(
      [item({ slug: 'a', id: 'a' }), item({ slug: 'b', id: 'b', posterUrl: null })],
      'content'
    );
    expect(tiles.map((t) => t.action)).toEqual([
      { kind: 'link', href: `${QUEWD_ORIGIN}/portfolio/a/recreate` },
    ]);
  });
});

describe('offers', () => {
  it('formats prices in whole dollars', () => {
    expect(formatUsd(15000)).toBe('$150');
    expect(formatUsd(15050)).toBe('$150.50');
  });
});
