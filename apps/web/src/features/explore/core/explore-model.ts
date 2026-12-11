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

/** Where a tile goes: a live quewd.com page, or a V2 Q chat with a prompt. */
export type TileAction =
  | { kind: 'link'; href: string }
  | { kind: 'ask'; prompt: string };

export interface VideoTile {
  key: string;
  title: string;
  subtitle: string;
  media: TileMedia;
  action: TileAction;
}

/** A live quewd.com address for a site path. */
export function liveHref(path: string): string {
  return new URL(path, QUEWD_ORIGIN).toString();
}

const kindOf = (item: Pick<PortfolioItem, 'slug'>) =>
  (kinds as Record<string, string>)[item.slug] ?? '';

/** The item's poster: the small one first (tiles are small), never a made-up image. */
export function posterOf(item: PortfolioItem): string | null {
  return (
    item.media4k?.posterSmallUrl ||
    item.posterHdUrl ||
    item.posterUrl ||
    item.media4k?.posterWebpUrl ||
    null
  );
}

/**
 * The loop a tile plays: the 720p loop, else 480p, else the item's other
 * loops; the 4K delivery file only when nothing smaller exists. `large` asks
 * for the 1080p-or-better file (the big top-row cards).
 */
export function loopOf(
  item: PortfolioItem,
  { large = false }: { large?: boolean } = {}
): string | null {
  const m = item.media4k;
  const small = [m?.loopHdUrl, item.loopUrl, m?.loopSdUrl, item.loopSdUrl];
  const big = [item.loopFhdUrl, m?.loopH264Url];
  const order = large ? [...big, ...small] : [...small, ...big];
  return (
    order.find((src): src is string => Boolean(src)) ||
    item.tileUrl ||
    item.videoUrl ||
    null
  );
}

/** A tile's media, or null when the item has no loop or no poster (never shown then). */
export function tileMedia(
  item: PortfolioItem,
  options?: { large?: boolean }
): TileMedia | null {
  const src = loopOf(item, options);
  const poster = posterOf(item);
  return src && poster ? { src, poster } : null;
}

/** The portfolio viewer on quewd.com, opened on one video. */
export function portfolioViewerHref(slug: string): string {
  return liveHref(`/portfolio?video=${encodeURIComponent(slug)}&from=explore`);
}

/** "Recreate" for one portfolio video (orders the same service on quewd.com). */
export function recreateHref(slug: string): string {
  return liveHref(`/portfolio/${encodeURIComponent(slug)}/recreate`);
}

// ---------------------------------------------------------------------------
// Top row: one flagship example per service (quewd.com portfolio-top-row.ts).

export interface TopRowService {
  service: string;
  label: string;
  slug: string;
  kinds: readonly string[];
}

export const TOP_ROW_SERVICES: readonly TopRowService[] = [
  {
    service: 'vsl',
    label: 'VSL',
    slug: 'portfolio-voltana-charging-vsl-horizontal',
    kinds: ['vsl'],
  },
  {
    service: 'spokesperson',
    label: 'Spokesperson',
    slug: 'presidio-presidio-apple-practice-horizontal',
    kinds: ['explainer', 'overview'],
  },
  {
    service: 'ugc',
    label: 'UGC',
    slug: 'shipforce-ugc-ad-pool',
    kinds: ['ugc'],
  },
  {
    service: 'ads',
    label: 'Ads',
    slug: 'cottonking-cottonking-oxford-shirt-vertical',
    kinds: ['ad'],
  },
  {
    service: 'demo',
    label: 'Demo',
    slug: 'enhancv-enhancv-ten-minute-resume-vertical-4k',
    kinds: ['demo'],
  },
  {
    service: 'organic',
    label: 'Organic',
    slug: 'airback-airback-brief-3-street-interviews-vertical-1080p',
    kinds: ['organic'],
  },
];

export const TOP_ROW_EXCLUDED_SLUGS: readonly string[] = [
  'portfolio-life-saver-pool-fence-vsl-2-after-consultation-booked-horizontal',
];

/** The row's cards: the configured video, else the first of the service's kinds; never a hole. */
export function topRowTiles(portfolio: readonly PortfolioItem[]): VideoTile[] {
  const used = new Set<string>();
  const tiles: VideoTile[] = [];
  const usable = portfolio.filter(
    (item) =>
      !TOP_ROW_EXCLUDED_SLUGS.includes(item.slug) &&
      tileMedia(item, { large: true })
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
      title: service.label,
      subtitle: item.client || item.title,
      media: tileMedia(item, { large: true })!,
      action: { kind: 'link', href: portfolioViewerHref(item.slug) },
    });
  }
  return tiles;
}

// ---------------------------------------------------------------------------
// Services: six tiles, each a loop of a different piece in that service.

export interface ServiceTileSpec {
  key: string;
  name: string;
  blurb: string;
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
const PODCAST_GIG = 'create-a-podcast-style-video-ad-for-your-brand-or-business';
const RAW_GIG =
  'create-authentic-raw-unedited-spokesperson-video-footage-as-your-male-actor';
const VSL_GIG = 'create-high-converting-vsl-video-sales-letter-or-sales-video';
const ON_CAMERA_GIG = 'create-a-tiktok-ad-video-with-me-on-camera-4102';
const VIRAL_AD_GIG = 'create-you-viral-ad-for-meta-and-tiktok';

export const SERVICE_TILES: readonly ServiceTileSpec[] = [
  {
    key: 'ugc',
    name: 'UGC',
    blurb: 'Creator-style videos that sell like a recommendation.',
    offerType: 'ugc',
    priceGig: UGC_GIG,
    kinds: ['ugc'],
  },
  {
    key: 'ads',
    name: 'Ads',
    blurb: 'Scroll-stopping video ads for Meta, TikTok and YouTube.',
    offerType: 'ad',
    priceGig: AD_GIG,
    kinds: ['ad'],
  },
  {
    key: 'spokesperson',
    name: 'Spokesperson',
    blurb: 'A professional on camera for your brand.',
    offerType: 'spokesperson',
    priceGig: SPOKESPERSON_GIG,
    kinds: ['explainer', 'overview'],
  },
  {
    key: 'vsls',
    name: 'VSLs',
    blurb: 'Video sales letters that turn viewers into buyers.',
    offerType: 'vsl',
    priceGig: VSL_GIG,
    kinds: ['vsl'],
  },
  {
    key: 'organic',
    name: 'Organic',
    blurb: 'Short-form content that grows your audience.',
    offerType: 'organic',
    priceGig: ON_CAMERA_GIG,
    kinds: ['testimonial', 'raw', 'organic'],
  },
  {
    key: 'editing',
    name: 'Editing',
    blurb: 'Hooks, captions and sound design, cut for retention.',
    offerType: null,
    priceGig: null,
    kinds: ['brand-film', 'promo', 'website-film'],
  },
];

export interface ServiceTile extends VideoTile {
  /** "from $150", or null for a new service. */
  price: string | null;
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
    const cents = gigPrice(catalog, spec.priceGig);
    tiles.push({
      key: spec.key,
      title: spec.name,
      subtitle: spec.blurb,
      media: tileMedia(item)!,
      price: cents ? `from ${formatUsd(cents)}` : null,
      action: {
        kind: 'link',
        href: spec.offerType
          ? liveHref(`/actors/offer?type=${spec.offerType}`)
          : liveHref('/studio'),
      },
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

/** A group's tiles, in feed order; each opens Recreate for that video. */
export function portfolioGroupTiles(
  portfolio: readonly PortfolioItem[],
  group: PortfolioGroup
): VideoTile[] {
  return portfolio
    .filter((item) => groupOf(item) === group)
    .flatMap((item) => {
      const media = tileMedia(item);
      return media
        ? [
            {
              key: item.id,
              title: item.title,
              subtitle: item.client ?? '',
              media,
              action: {
                kind: 'link' as const,
                href: recreateHref(item.slug),
              },
            },
          ]
        : [];
    })
    .slice(0, GROUP_TILE_COUNT[group]);
}

export function groupViewAllHref(group: PortfolioGroup): string {
  return liveHref(`/portfolio?group=${group}`);
}

// ---------------------------------------------------------------------------
// Quewd offers: the 12 service posters (art served by quewd.com).

export type PosterStar = 'eric' | 'cherish';

export interface OfferPosterSpec {
  key: string;
  name: string;
  star: PosterStar;
  gigSlug: string;
}

export const OFFER_POSTERS: readonly OfferPosterSpec[] = [
  { key: 'ugc', name: 'UGC', star: 'eric', gigSlug: UGC_GIG },
  { key: 'ads', name: 'Ads', star: 'cherish', gigSlug: AD_GIG },
  {
    key: 'spokesperson',
    name: 'Spokesperson',
    star: 'eric',
    gigSlug: SPOKESPERSON_GIG,
  },
  { key: 'vsls', name: 'VSLs', star: 'cherish', gigSlug: VSL_GIG },
  { key: 'podcast-ads', name: 'Podcast Ads', star: 'eric', gigSlug: PODCAST_GIG },
  { key: 'organic', name: 'Organic', star: 'cherish', gigSlug: ON_CAMERA_GIG },
  { key: 'editing', name: 'Editing', star: 'eric', gigSlug: AD_GIG },
  {
    key: 'product-demos',
    name: 'Product Demos',
    star: 'cherish',
    gigSlug: UGC_GIG,
  },
  { key: 'raw-footage', name: 'Raw Footage', star: 'eric', gigSlug: RAW_GIG },
  { key: 'unboxing', name: 'Unboxing', star: 'cherish', gigSlug: UGC_GIG },
  { key: 'commercials', name: 'Commercials', star: 'eric', gigSlug: AD_GIG },
  { key: 'courses', name: 'Courses', star: 'cherish', gigSlug: VIRAL_AD_GIG },
];

export const POSTER_STAR_NAMES: Record<PosterStar, string> = {
  eric: 'Eric G',
  cherish: 'Cherish',
};

const POSTER_ART_VERSION = 8;
const POSTER_REVISIONS: Readonly<Partial<Record<string, string>>> = {
  ads: 'v3',
  vsls: 'v5',
  organic: 'v2',
  'product-demos': 'v4',
  courses: 'v2',
};

export function posterArt(key: string, width: 640 | 1280): string {
  const revision = POSTER_REVISIONS[key];
  const name = revision ? `${key}-${revision}` : key;
  return liveHref(
    `/marketplace/service-posters/${name}-${width}.webp?v=${POSTER_ART_VERSION}`
  );
}

export function posterAvatar(star: PosterStar): string {
  return liveHref(
    `/marketplace/service-posters/avatar-${star}.webp?v=${POSTER_ART_VERSION}`
  );
}

export interface OfferPoster {
  key: string;
  name: string;
  star: string;
  art: string;
  avatar: string;
  price: string | null;
  words: string | null;
  href: string;
}

/** Every poster opens its live gig; the price line comes from the catalog. */
export function offerPosters(catalog: readonly CatalogProduct[]): OfferPoster[] {
  return OFFER_POSTERS.map((spec) => {
    const product = catalog.find((p) => p.slug === spec.gigSlug);
    const cents = gigPrice(catalog, spec.gigSlug);
    const words = product?.startingIncludedWords;
    return {
      key: spec.key,
      name: spec.name,
      star: POSTER_STAR_NAMES[spec.star],
      art: posterArt(spec.key, 640),
      avatar: posterAvatar(spec.star),
      price: cents ? `from ${formatUsd(cents)}` : null,
      words: words ? `up to ${words} words` : null,
      href: liveHref(`/services/reelroom/${spec.gigSlug}`),
    };
  });
}

// ---------------------------------------------------------------------------
// Ask Q: the live page's "Claude + Quewd MCP" prompts, asked of V2's own Q.

export interface AskPrompt {
  key: string;
  title: string;
  tags: readonly string[];
  prompt: string;
}

export const ASK_PROMPTS: readonly AskPrompt[] = [
  {
    key: 'order-spokesperson',
    title: 'Order a spokesperson video',
    tags: ['Order', 'Spokesperson'],
    prompt: 'Order a spokesperson video from Quewd for me.',
  },
  {
    key: 'script-to-order',
    title: 'Turn my script into an order',
    tags: ['Script', 'Order'],
    prompt: 'Turn my script into a Quewd order.',
  },
  {
    key: 'check-quew',
    title: 'Check my Quew',
    tags: ['Quew'],
    prompt: 'Check my Quew: what is in progress and what needs me?',
  },
  {
    key: 'schedule-plan',
    title: 'Schedule my plan',
    tags: ['Schedule', 'Quew'],
    prompt: 'Schedule my plan in my Quew.',
  },
  {
    key: 'month-of-content',
    title: 'Plan a month of content',
    tags: ['Bulk', 'Order'],
    prompt: 'Plan a month of video content for my brand.',
  },
  {
    key: 'edit-in-studio',
    title: 'Edit my video in Studio',
    tags: ['Studio', 'Edit'],
    prompt: 'Edit my video in Quewd Studio.',
  },
  {
    key: 'clip-under-limit',
    title: 'Generate a clip under a limit',
    tags: ['Studio', 'Generate'],
    prompt: 'Generate a video clip in Quewd Studio and keep it under my spending limit.',
  },
  {
    key: 'spend-this-month',
    title: 'What did I spend this month',
    tags: ['Spending', 'Quew'],
    prompt: 'What did I spend on Quewd this month?',
  },
];

/** The whole page's content from the two public reads. */
export interface ExploreContent {
  top: VideoTile[];
  services: ServiceTile[];
  shorts: VideoTile[];
  content: VideoTile[];
  offers: OfferPoster[];
}

export function exploreContent(
  portfolio: readonly PortfolioItem[],
  catalog: readonly CatalogProduct[]
): ExploreContent {
  return {
    top: topRowTiles(portfolio),
    services: serviceTiles(portfolio, catalog),
    shorts: portfolioGroupTiles(portfolio, 'shorts'),
    content: portfolioGroupTiles(portfolio, 'content'),
    offers: offerPosters(catalog),
  };
}
