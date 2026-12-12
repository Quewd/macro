import { describe, expect, it } from 'vitest';
import sample from './explore-live-sample.json';
import {
  type CatalogProduct,
  exploreContent,
  formatUsd,
  groupOf,
  isFourK,
  loopOf,
  type PortfolioItem,
  portfolioGroupTiles,
  STUDIO_HREF,
  searchPortfolio,
  serviceTiles,
  TOP_ROW_SERVICES,
  topRowTiles,
  type VideoTile,
} from './explore-model';
import { HERO_CATEGORIES } from './hero-catalog';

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
      item({ slug: 'cherish-ugc-ad-purse', id: 'a' }),
      item({ slug: 'no-video', id: 'b', loopUrl: null }),
    ]);
    expect(tiles.map((t) => t.service)).toEqual(['ugc']);
  });

  it('plays the 4K loop first, then 1080p, then the small one', () => {
    const small = { loopUrl: 'https://cdn.example/720.mp4' };
    const fhd = { ...small, loopFhdUrl: 'https://cdn.example/1080.mp4' };
    const uhd = {
      ...fhd,
      media4k: { loopH264Url: 'https://cdn.example/2160.mp4' },
    };
    expect(loopOf(item(uhd))).toBe('https://cdn.example/2160.mp4');
    expect(loopOf(item(fhd))).toBe('https://cdn.example/1080.mp4');
    expect(loopOf(item(small))).toBe('https://cdn.example/720.mp4');
  });
});

describe('4K and variety (must not break)', () => {
  const content = exploreContent(PORTFOLIO, CATALOG);
  const bySrc = new Map(PORTFOLIO.map((p) => [loopOf(p), p]));
  const itemOf = (src: string) => bySrc.get(src)!;

  it('plays a 4K loop in every big tile', () => {
    for (const { media } of [
      ...content.top,
      ...content.shorts,
      ...content.asks,
    ])
      expect(isFourK(itemOf(media.src)), media.src).toBe(true);
    expect(content.funnel.vsl?.src).toMatch(/h264\.mp4$/);
    expect(content.funnel.thanks?.src).toMatch(/h264\.mp4$/);
  });

  it('fills the studio grid from fifteen different clients', () => {
    const clients = content.shorts.map((tile) => {
      const found = itemOf(tile.media.src);
      return found.client || found.slug;
    });
    expect(new Set(clients).size).toBe(15);
  });

  it('gives the funnel twelve different videos and the band eight', () => {
    const { ads, vsl, thanks } = content.funnel;
    expect(new Set([...ads, vsl, thanks].map((m) => m?.src)).size).toBe(12);
    expect(content.asks).toHaveLength(8);
  });

  it('finds every named hero clip in the portfolio, in 4K', () => {
    for (const { clips } of HERO_CATEGORIES)
      for (const clip of clips)
        if ('slug' in clip) {
          const found = PORTFOLIO.find((p) => p.slug === clip.slug);
          expect(found && isFourK(found), clip.slug).toBe(true);
        }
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

describe('searchPortfolio', () => {
  const kindLabel = (kind: string) => kind;
  const titles = (query: string, kinds: string[] = []) => {
    const found = searchPortfolio(PORTFOLIO, { query, kinds, kindLabel });
    return [...found.shorts, ...found.content];
  };

  it('finds videos by title, whatever the case', () => {
    const [first] = titles('');
    expect(first).toBeDefined();
    const found = titles(` ${first.title.toUpperCase()} `);
    expect(found.map((tile) => tile.key)).toContain(first.key);
  });

  it('keeps only the chosen kinds', () => {
    const [first] = titles('');
    const found = titles('', [first.kind]);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((tile) => tile.kind === first.kind)).toBe(true);
    expect(found.length).toBeLessThan(titles('').length);
  });

  it('finds nothing for text no video holds', () => {
    expect(titles('zzzzzz')).toEqual([]);
  });
});
