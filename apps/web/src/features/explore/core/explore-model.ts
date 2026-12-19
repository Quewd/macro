import { posterFile } from '@app/features/public-site/data/poster-art';
import kinds from './portfolio-kinds.json';

/**
 * Explore's content, built from the live quewd.com public catalog and portfolio
 * (read-only). Every function here only uses its inputs, so the page's sections
 * are tested without a browser. The rules mirror quewd.com's Explore
 * (apps/saas/modules/commerce on release/next): portfolio-top-row.ts,
 * explore-service-tile-media.ts, ExploreServicePosters.tsx, portfolio-sections.ts.
 */

/** quewd.com: where an action V2 has no equivalent for opens. */
export const QUEWD_ORIGIN = 'https://quewd.com';

export interface PortfolioMedia4k {
  loopH264Url?: string | null;
  loopHevcUrl?: string | null;
  loopHevcType?: string | null;
  loopHdUrl?: string | null;
  loopSdUrl?: string | null;
  loopIs4k?: boolean | null;
  posterSmallUrl?: string | null;
  posterWebpUrl?: string | null;
}

/** One item of `GET /api/commerce/portfolio` (only the fields Explore reads). */
export interface PortfolioItem {
  id: string;
  slug: string;
  title: string;
  client?: string | null;
  width: number;
  height: number;
  videoUrl?: string | null;
  tileUrl?: string | null;
  loopUrl?: string | null;
  loopSdUrl?: string | null;
  loopFhdUrl?: string | null;
  posterUrl?: string | null;
  posterHdUrl?: string | null;
  media4k?: PortfolioMedia4k | null;
}

/** One product of `GET /api/commerce/catalog`. */
export interface CatalogProduct {
  id: string;
  slug: string;
  title: string;
  kind: string;
  startingPriceCents?: number | null;
  startingIncludedWords?: number | null;
}

/** A muted loop and the poster shown until (or instead of) it plays. */
export interface TileMedia {
  src: string;
  poster: string;
}

/** A video tile: what it plays and the live quewd.com page it opens. */
export interface VideoTile {
  key: string;
  media: TileMedia;
  href: string;
}

/** A tile of one portfolio video, which opens over the page by its slug. */
export interface WorkTile extends VideoTile {
  slug: string;
}

/** A live quewd.com address for a site path. */
export function liveHref(path: string): string {
  return new URL(path, QUEWD_ORIGIN).toString();
}

const kindOf = (item: Pick<PortfolioItem, 'slug'>) =>
  (kinds as Record<string, string>)[item.slug] ?? '';

/** The item's poster: the 1080p one first (it stands in for a 4K loop), never a made-up image. */
export function posterOf(item: PortfolioItem): string | null {
  return (
    item.media4k?.posterWebpUrl ||
    item.posterHdUrl ||
    item.media4k?.posterSmallUrl ||
    item.posterUrl ||
    null
  );
}

/**
 * The loop a tile plays: the 4K delivery file everywhere on Explore, else the
 * 1080p loop, else the sharpest of what the item has.
 */
export function loopOf(item: PortfolioItem): string | null {
  const m = item.media4k;
  return (
    [
      m?.loopH264Url,
      item.loopFhdUrl,
      m?.loopHdUrl,
      item.loopUrl,
      item.tileUrl,
      item.videoUrl,
      m?.loopSdUrl,
      item.loopSdUrl,
    ].find((src): src is string => Boolean(src)) ?? null
  );
}

/** Whether the item plays in 4K: a 4K delivery loop made from a 4K master. */
export function isFourK(item: PortfolioItem): boolean {
  return (
    Boolean(item.media4k?.loopH264Url) &&
    Math.min(item.width, item.height) >= FOUR_K_SHORT_SIDE
  );
}

/** A 4K frame's short side, in either direction. */
const FOUR_K_SHORT_SIDE = 2160;

/** A tile's media, or null when the item has no loop or no poster (never shown then). */
export function tileMedia(item: PortfolioItem): TileMedia | null {
  const src = loopOf(item);
  const poster = posterOf(item);
  return src && poster ? { src, poster } : null;
}

/** Who a video was made for: its client, else the video itself. */
const projectOf = (item: PortfolioItem) => item.client || item.slug;

/**
 * The items with 4K ones first, then one per client in turn, so a grid never
 * shows a run of one client's work. Feed order breaks ties.
 */
export function spreadByClient(
  items: readonly PortfolioItem[]
): PortfolioItem[] {
  const turns = new Map<string, number>();
  return items
    .map((item, index) => {
      const turn = turns.get(projectOf(item)) ?? 0;
      turns.set(projectOf(item), turn + 1);
      return { item, index, turn };
    })
    .sort(
      (a, b) =>
        Number(isFourK(b.item)) - Number(isFourK(a.item)) ||
        a.turn - b.turn ||
        a.index - b.index
    )
    .map(({ item }) => item);
}

/**
 * V2's own public pages (portfolio, service listings) are app paths, opened in
 * place; only pages V2 does not have yet stay on {@link liveHref}.
 */
export function isSitePath(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//');
}

/** Every Studio and Editing link: the editing gig, until V2 has a Studio page. */
export const STUDIO_HREF =
  '/services/reelroom/create-a-professional-social-media-ad-video';

/** V2's portfolio viewer, opened on one video of its group. */
export function portfolioViewerHref(
  slug: string,
  group: PortfolioGroup
): string {
  return `/portfolio?video=${encodeURIComponent(slug)}&group=${group}`;
}

// ---------------------------------------------------------------------------
// Top row: one flagship example per service (quewd.com portfolio-top-row.ts).

export type TopRowServiceKey =
  | 'vsl'
  | 'spokesperson'
  | 'ugc'
  | 'ads'
  | 'demo'
  | 'organic';

export interface TopRowService {
  service: TopRowServiceKey;
  slug: string;
  kinds: readonly string[];
}

export const TOP_ROW_SERVICES: readonly TopRowService[] = [
  {
    service: 'vsl',
    slug: 'portfolio-voltana-charging-vsl-horizontal',
    kinds: ['vsl'],
  },
  {
    service: 'spokesperson',
    slug: 'presidio-presidio-apple-practice-horizontal',
    kinds: ['explainer', 'overview'],
  },
  {
    service: 'ugc',
    slug: 'cherish-ugc-ad-purse',
    kinds: ['ugc'],
  },
  {
    service: 'ads',
    slug: 'cottonking-cottonking-oxford-shirt-vertical',
    kinds: ['ad'],
  },
  {
    service: 'demo',
    slug: 'enhancv-enhancv-ten-minute-resume-vertical-4k',
    kinds: ['demo'],
  },
  {
    service: 'organic',
    slug: 'apw-services-apw-services-apw-testimonial-vertical',
    kinds: ['testimonial', 'organic'],
  },
];

export const TOP_ROW_EXCLUDED_SLUGS: readonly string[] = [
  'portfolio-life-saver-pool-fence-vsl-2-after-consultation-booked-horizontal',
];

export interface TopRowTile extends WorkTile {
  service: TopRowServiceKey;
  /** The client, else the video's title. */
  client: string;
}

/** The row's cards: the configured video, else the first of the service's kinds; never a hole. */
export function topRowTiles(portfolio: readonly PortfolioItem[]): TopRowTile[] {
  const used = new Set<string>();
  const tiles: TopRowTile[] = [];
  const usable = portfolio.filter(
    (item) => !TOP_ROW_EXCLUDED_SLUGS.includes(item.slug) && tileMedia(item)
  );
  for (const service of TOP_ROW_SERVICES) {
    const item =
      usable.find((c) => c.slug === service.slug && !used.has(c.slug)) ??
      usable.find(
        (c) => !used.has(c.slug) && service.kinds.includes(kindOf(c))
      );
    if (!item) continue;
    used.add(item.slug);
    tiles.push({
      key: item.id,
      slug: item.slug,
      service: service.service,
      client: item.client || item.title,
      media: tileMedia(item)!,
      href: portfolioViewerHref(item.slug, groupOf(item) ?? 'shorts'),
    });
  }
  return tiles;
}

// ---------------------------------------------------------------------------
// Services: six tiles, each a loop of a different piece in that service.

export type ServiceKey =
  | 'ugc'
  | 'ads'
  | 'spokesperson'
  | 'vsls'
  | 'organic'
  | 'editing';

export interface ServiceTileSpec {
  key: ServiceKey;
  /** The live offer page's `type`, or null for Editing (opens Studio). */
  offerType: string | null;
  /** The gig whose starting price the tile shows; null shows "New". */
  priceGig: string | null;
  kinds: readonly string[];
}

const UGC_GIG =
  'create-a-ugc-spokesperson-video-for-your-business-or-brand-i-am-male-creator';
const AD_GIG = 'create-a-professional-social-media-ad-video';
const SPOKESPERSON_GIG =
  'record-a-4k-business-spokesperson-video-for-your-website-or-brand';
const PODCAST_GIG =
  'create-a-podcast-style-video-ad-for-your-brand-or-business';
const RAW_GIG =
  'create-authentic-raw-unedited-spokesperson-video-footage-as-your-male-actor';
const VSL_GIG = 'create-high-converting-vsl-video-sales-letter-or-sales-video';
const ON_CAMERA_GIG = 'create-a-tiktok-ad-video-with-me-on-camera-4102';
const VIRAL_AD_GIG = 'create-you-viral-ad-for-meta-and-tiktok';

export const SERVICE_TILES: readonly ServiceTileSpec[] = [
  {
    key: 'ugc',
    offerType: 'ugc',
    priceGig: UGC_GIG,
    kinds: ['ugc'],
  },
  {
    key: 'ads',
    offerType: 'ad',
    priceGig: AD_GIG,
    kinds: ['ad'],
  },
  {
    key: 'spokesperson',
    offerType: 'spokesperson',
    priceGig: SPOKESPERSON_GIG,
    kinds: ['explainer', 'overview'],
  },
  {
    key: 'vsls',
    offerType: 'vsl',
    priceGig: VSL_GIG,
    kinds: ['vsl'],
  },
  {
    key: 'organic',
    offerType: 'organic',
    priceGig: ON_CAMERA_GIG,
    kinds: ['testimonial', 'raw', 'organic'],
  },
  {
    key: 'editing',
    offerType: null,
    priceGig: null,
    kinds: ['brand-film', 'promo', 'website-film'],
  },
];

export interface ServiceTile extends VideoTile {
  key: ServiceKey;
  /** The starting price in cents, or null for a new service. */
  priceCents: number | null;
}

/** "$150" from cents; whole dollars stay whole. */
export function formatUsd(cents: number): string {
  const dollars = cents / 100;
  return `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}`;
}

/** A gig's starting price, or null when the catalog does not have it. */
export function gigPrice(
  catalog: readonly CatalogProduct[],
  slug: string | null
): number | null {
  if (!slug) return null;
  const cents = catalog.find((p) => p.slug === slug)?.startingPriceCents;
  return typeof cents === 'number' && cents > 0 ? cents : null;
}

/**
 * The six service tiles. Each plays a different piece (never one of the top
 * row's); a service with no piece in the feed is left out, never a gradient.
 */
export function serviceTiles(
  portfolio: readonly PortfolioItem[],
  catalog: readonly CatalogProduct[]
): ServiceTile[] {
  const taken = new Set<string>([
    ...TOP_ROW_EXCLUDED_SLUGS,
    ...topRowTiles(portfolio).map((tile) => tile.key),
  ]);
  const tiles: ServiceTile[] = [];
  for (const spec of SERVICE_TILES) {
    const item = spec.kinds
      .map((kind) =>
        portfolio.find(
          (c) =>
            !taken.has(c.id) &&
            !taken.has(c.slug) &&
            kindOf(c) === kind &&
            tileMedia(c)
        )
      )
      .find(Boolean);
    if (!item) continue;
    taken.add(item.id);
    tiles.push({
      key: spec.key,
      media: tileMedia(item)!,
      priceCents: gigPrice(catalog, spec.priceGig),
      href: spec.offerType ? '/services/reelroom/actors-offer' : STUDIO_HREF,
    });
  }
  return tiles;
}

// ---------------------------------------------------------------------------
// Portfolio groups: vertical work ("Quewd Studio by Community"), then horizontal ("Quewd Content").

export type PortfolioGroup = 'shorts' | 'content';

export const GROUP_TILE_COUNT: Record<PortfolioGroup, number> = {
  shorts: 15,
  content: 12,
};

export function groupOf(
  item: Pick<PortfolioItem, 'width' | 'height'>
): PortfolioGroup | null {
  if (!(item.width > 0 && item.height > 0) || item.width === item.height)
    return null;
  return item.height > item.width ? 'shorts' : 'content';
}

export interface PortfolioTile extends WorkTile {
  title: string;
  client: string;
  /** The video's kind (`portfolio-kinds.json`), shown as its tag; '' when unknown. */
  kind: string;
}

/** A group's tiles, 4K first and spread across clients; `without` leaves videos out. */
export function portfolioGroupTiles(
  portfolio: readonly PortfolioItem[],
  group: PortfolioGroup,
  without: readonly string[] = []
): PortfolioTile[] {
  return spreadByClient(
    portfolio.filter(
      (item) => groupOf(item) === group && !without.includes(item.slug)
    )
  )
    .flatMap((item) => portfolioTile(item, group) ?? [])
    .slice(0, GROUP_TILE_COUNT[group]);
}

function portfolioTile(
  item: PortfolioItem,
  group: PortfolioGroup
): PortfolioTile | null {
  const media = tileMedia(item);
  return (
    media && {
      key: item.id,
      slug: item.slug,
      title: item.title,
      client: item.client ?? '',
      kind: kindOf(item),
      media,
      href: portfolioViewerHref(item.slug, group),
    }
  );
}

/** The kinds the portfolio holds. */
export function portfolioKinds(
  portfolio: readonly PortfolioItem[]
): ReadonlySet<string> {
  return new Set(portfolio.map(kindOf));
}

/** Every video whose title, client or kind holds the text, of the chosen kinds. */
export function searchPortfolio(
  portfolio: readonly PortfolioItem[],
  search: {
    query: string;
    kinds: readonly string[];
    kindLabel: (kind: string) => string;
  }
): Record<PortfolioGroup, PortfolioTile[]> {
  const query = search.query.trim().toLowerCase();
  const found: Record<PortfolioGroup, PortfolioTile[]> = {
    shorts: [],
    content: [],
  };
  for (const item of portfolio) {
    const kind = kindOf(item);
    if (search.kinds.length > 0 && !search.kinds.includes(kind)) continue;
    const text = [item.title, item.client ?? '', search.kindLabel(kind)];
    if (!text.join(' ').toLowerCase().includes(query)) continue;
    const group = groupOf(item) ?? 'shorts';
    const tile = portfolioTile(item, group);
    if (tile) found[group].push(tile);
  }
  return found;
}

/**
 * Where the home page's own links go. Each one is a page V2 has: the old
 * quewd.com pages they named (/connect, /explore/everything, /talent/apply,
 * /messages) are not part of V2, and their links were dead (site audit 12-18).
 * "View all" and "Explore more" open all the work, "Message us" the support
 * page; the MCP and talent buttons, which had no page, are gone.
 */
export const HOME_LINKS = {
  offersViewAll: '/portfolio',
  more: '/portfolio',
  message: '/support',
} as const;

export function groupViewAllHref(group: PortfolioGroup): string {
  return `/portfolio?group=${group}`;
}

// ---------------------------------------------------------------------------
// Quewd offers: the 12 service posters (art served by quewd.com).

export type PosterStar = 'eric' | 'cherish';

export type OfferKey =
  | 'ugc'
  | 'ads'
  | 'spokesperson'
  | 'vsls'
  | 'podcast-ads'
  | 'organic'
  | 'editing'
  | 'product-demos'
  | 'raw-footage'
  | 'unboxing'
  | 'commercials'
  | 'courses';

export interface OfferPosterSpec {
  key: OfferKey;
  star: PosterStar;
  gigSlug: string;
}

export const OFFER_POSTERS: readonly OfferPosterSpec[] = [
  { key: 'ugc', star: 'eric', gigSlug: UGC_GIG },
  { key: 'ads', star: 'cherish', gigSlug: AD_GIG },
  {
    key: 'spokesperson',
    star: 'eric',
    gigSlug: SPOKESPERSON_GIG,
  },
  { key: 'vsls', star: 'cherish', gigSlug: VSL_GIG },
  { key: 'podcast-ads', star: 'eric', gigSlug: PODCAST_GIG },
  { key: 'organic', star: 'cherish', gigSlug: ON_CAMERA_GIG },
  { key: 'editing', star: 'eric', gigSlug: AD_GIG },
  {
    key: 'product-demos',
    star: 'cherish',
    gigSlug: UGC_GIG,
  },
  { key: 'raw-footage', star: 'eric', gigSlug: RAW_GIG },
  { key: 'unboxing', star: 'cherish', gigSlug: UGC_GIG },
  { key: 'commercials', star: 'eric', gigSlug: AD_GIG },
  { key: 'courses', star: 'cherish', gigSlug: VIRAL_AD_GIG },
];

export const POSTER_STAR_NAMES: Record<PosterStar, string> = {
  eric: 'Eric G',
  cherish: 'Cherish',
};

const POSTER_REVISIONS: Readonly<Partial<Record<string, string>>> = {
  ads: 'v3',
  vsls: 'v5',
  organic: 'v2',
  'product-demos': 'v4',
  courses: 'v2',
};

/** A poster's art, from V2's own copy (features/public-site/data/posters). */
export function posterArt(key: string): string {
  const revision = POSTER_REVISIONS[key];
  return posterFile(`${revision ? `${key}-${revision}` : key}-640`) ?? '';
}

export function posterAvatar(star: PosterStar): string {
  return posterFile(`avatar-${star}`) ?? '';
}

export interface OfferPoster {
  key: OfferKey;
  star: string;
  art: string;
  avatar: string;
  priceCents: number | null;
  /** The words the starting package includes, or null. */
  words: number | null;
  href: string;
}

/** Every poster opens its live gig; the price line comes from the catalog. */
export function offerPosters(
  catalog: readonly CatalogProduct[]
): OfferPoster[] {
  return OFFER_POSTERS.map((spec) => {
    const product = catalog.find((p) => p.slug === spec.gigSlug);
    return {
      key: spec.key,
      star: POSTER_STAR_NAMES[spec.star],
      art: posterArt(spec.key),
      avatar: posterAvatar(spec.star),
      priceCents: gigPrice(catalog, spec.gigSlug),
      words: product?.startingIncludedWords || null,
      href: `/services/reelroom/${spec.gigSlug}`,
    };
  });
}

// ---------------------------------------------------------------------------
// Ask Q: the live page's "Claude + Quewd MCP" prompts, asked of V2's own Q.

export type AskKey =
  | 'orderSpokesperson'
  | 'scriptToOrder'
  | 'checkQuew'
  | 'schedulePlan'
  | 'monthOfContent'
  | 'editInStudio'
  | 'clipUnderLimit'
  | 'spendThisMonth';

export type AskTag =
  | 'order'
  | 'spokesperson'
  | 'script'
  | 'quew'
  | 'schedule'
  | 'bulk'
  | 'studio'
  | 'edit'
  | 'generate'
  | 'spending';

/** One use case; its title is a message under the key, its loop a wide video of ours. */
export interface AskPrompt {
  key: AskKey;
  tags: readonly AskTag[];
  slug: string;
}

export const ASK_PROMPTS: readonly AskPrompt[] = [
  {
    key: 'orderSpokesperson',
    tags: ['order', 'spokesperson'],
    slug: 'business-merit-board-business-merit-board-recognition-clean-horizontal',
  },
  {
    key: 'scriptToOrder',
    tags: ['script', 'order'],
    slug: 'trusted-leader-360-trusted-leader-360-rater-introduction-horizontal',
  },
  {
    key: 'checkQuew',
    tags: ['quew'],
    slug: 'copyxgold-copyxgold-overview-horizontal',
  },
  {
    key: 'schedulePlan',
    tags: ['schedule', 'quew'],
    slug: 'presidio-presidio-apple-three-questions-horizontal',
  },
  {
    key: 'monthOfContent',
    tags: ['bulk', 'order'],
    slug: 'apt-apt-testimonial-b-roll-revision-horizontal',
  },
  {
    key: 'editInStudio',
    tags: ['studio', 'edit'],
    slug: 'portfolio-apex-social-website-to-hyperframes-horizontal',
  },
  {
    key: 'clipUnderLimit',
    tags: ['studio', 'generate'],
    slug: 'portfolio-empowerled-led-lighting-rebates-horizontal-4k-final',
  },
  {
    key: 'spendThisMonth',
    tags: ['spending', 'quew'],
    slug: 'cinelot-cinelot-03-film-protection-horizontal-4k',
  },
];

export interface AskTile extends AskPrompt {
  media: TileMedia;
}

/** The Claude band's use cases, each with its loop; one with no video in the feed is left out. */
export function askTiles(portfolio: readonly PortfolioItem[]): AskTile[] {
  return ASK_PROMPTS.flatMap((prompt) => {
    const item = portfolio.find((c) => c.slug === prompt.slug);
    const media = item && tileMedia(item);
    return media ? [{ ...prompt, media }] : [];
  });
}

// ---------------------------------------------------------------------------
// Full Funnel: ten ads, a sales letter and a thank-you video.

export const FUNNEL_AD_SLUGS: readonly string[] = [
  'sitetobuy-sitetobuy-ad-10-vertical',
  'shipforce-shipforce-script-2-hook-1-savings-walkthrough-vertical-4k',
  'enhancv-enhancv-ten-minute-resume-vertical-4k',
  'portfolio-vocuno-hook-1-all-engines-vertical',
  'dct-distro-dct-distro-music-distribution-promo-vertical-4k',
  'betterbuzz-betterbuzz-pouches-vertical',
  'cottonking-cottonking-oxford-shirt-vertical',
  'barfit-barfit-law-license-vertical',
  'portfolio-kira-live-demo-vertical-4k-final',
  'mod-mod-shift-work-vertical',
];
const FUNNEL_VSL_SLUG = 'portfolio-voltana-charging-precall-horizontal';
const FUNNEL_THANKS_SLUG = 'allo-finance-allo-finance-app-launch-vertical-4k';

export interface FunnelMedia {
  ads: TileMedia[];
  vsl: TileMedia | null;
  thanks: TileMedia | null;
}

/**
 * An ad in the funnel's cluster is under 100px wide: its 720p loop already has
 * more pixels than the screen shows, and ten 4K decodes at once would stutter.
 */
const thumbMedia = (item: PortfolioItem): TileMedia | null => {
  const media = tileMedia(item);
  return media && { ...media, src: item.media4k?.loopHdUrl ?? media.src };
};

/** The band's twelve loops; a named video missing from the feed gives way to the next of its shape. */
export function funnelMedia(portfolio: readonly PortfolioItem[]): FunnelMedia {
  const used = new Set<string>();
  const take = (
    slug: string,
    group: PortfolioGroup,
    mediaOf = tileMedia
  ): TileMedia | null => {
    const fits = (item: PortfolioItem) =>
      !used.has(item.slug) && groupOf(item) === group && tileMedia(item);
    const item =
      portfolio.find((c) => c.slug === slug && fits(c)) ??
      spreadByClient(portfolio.filter(fits)).find(
        (c) => !FUNNEL_AD_SLUGS.includes(c.slug)
      );
    if (!item) return null;
    used.add(item.slug);
    return mediaOf(item);
  };
  const thanks = take(FUNNEL_THANKS_SLUG, 'shorts');
  const vsl = take(FUNNEL_VSL_SLUG, 'content');
  const ads = FUNNEL_AD_SLUGS.flatMap(
    (slug) => take(slug, 'shorts', thumbMedia) ?? []
  );
  return { ads, vsl, thanks };
}

/** The whole page's content from the two public reads. */
export interface ExploreContent {
  top: TopRowTile[];
  services: ServiceTile[];
  shorts: PortfolioTile[];
  content: PortfolioTile[];
  asks: AskTile[];
  funnel: FunnelMedia;
  offers: OfferPoster[];
}

export function exploreContent(
  portfolio: readonly PortfolioItem[],
  catalog: readonly CatalogProduct[]
): ExploreContent {
  const top = topRowTiles(portfolio);
  return {
    top,
    services: serviceTiles(portfolio, catalog),
    shorts: portfolioGroupTiles(portfolio, 'shorts'),
    content: portfolioGroupTiles(portfolio, 'content', [
      ...top.map((tile) => tile.slug),
      ...TOP_ROW_EXCLUDED_SLUGS,
    ]),
    asks: askTiles(portfolio),
    funnel: funnelMedia(portfolio),
    offers: offerPosters(catalog),
  };
}
