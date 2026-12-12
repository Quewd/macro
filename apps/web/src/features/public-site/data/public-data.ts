import type { MediaTokens } from '../core/media-tokens';
/**
 * quewd.com's public catalog and portfolio, as V2's own data
 * (scripts/quewd-public-data.ts keeps them fresh). Explore, /portfolio,
 * /p/<handle> and /services read these; nothing asks the old app. The files
 * load in their own chunk, only on the pages that show them.
 */
export interface PublicPortfolioMedia4k {
  loopH264Url?: string | null;
  loopHevcUrl?: string | null;
  loopHevcType?: string | null;
  loopHdUrl?: string | null;
  loopSdUrl?: string | null;
  loopIs4k?: boolean | null;
  hlsUrl?: string | null;
  hls4kUrl?: string | null;
  posterSmallUrl?: string | null;
  posterLargeUrl?: string | null;
  posterWebpUrl?: string | null;
}

export interface PublicCreator {
  name?: string | null;
  /** A storage file name, not an address. */
  avatarUrl?: string | null;
  /** The creator's profile on quewd.com, e.g. `/@handle`. */
  href?: string | null;
  userId?: string | null;
}

/** One portfolio video (quewd.com `GET /api/commerce/portfolio?scope=all`). */
export interface PublicPortfolioItem {
  id: string;
  slug: string;
  title: string;
  client?: string | null;
  videoType?: string | null;
  format?: string | null;
  description?: string | null;
  width: number;
  height: number;
  videoUrl?: string | null;
  tileUrl?: string | null;
  loopUrl?: string | null;
  loopSdUrl?: string | null;
  loopFhdUrl?: string | null;
  posterUrl?: string | null;
  posterHdUrl?: string | null;
  media4k?: PublicPortfolioMedia4k | null;
  creator?: PublicCreator | null;
  featured?: boolean | null;
}

/** One catalog product (quewd.com `GET /api/commerce/catalog`). */
export interface PublicCatalogProduct {
  id: string;
  slug: string;
  title: string;
  kind: string;
  description?: string | null;
  thumbnailUrl?: string | null;
  startingPriceCents?: number | null;
  currency?: string | null;
  deliveryDays?: number | null;
  packageCount?: number | null;
  startingIncludedWords?: number | null;
  bestSeller?: boolean | null;
}

/**
 * The media signatures that shipped with the bundle (the old CDN's guest
 * tokens, good until 2027-01-31). Used only when V2's image proxy service
 * cannot sign (`/public-media/explore` not 200), so videos still play.
 */
export async function loadFallbackTokens(): Promise<MediaTokens> {
  const data = await import('./media-fallback.json');
  return data.default as MediaTokens;
}

export async function loadPublicPortfolio(): Promise<PublicPortfolioItem[]> {
  const data = await import('./portfolio.json');
  return (data.default as unknown as { items: PublicPortfolioItem[] }).items;
}

export async function loadPublicCatalog(): Promise<PublicCatalogProduct[]> {
  const data = await import('./catalog.json');
  return (data.default as unknown as { products: PublicCatalogProduct[] })
    .products;
}

/** One package of a listing (quewd.com `GET /api/commerce/store/<store>/<slug>`). */
export interface PublicPackage {
  key: string;
  title: string;
  description?: string | null;
  priceCents: number;
  deliverables: string[];
  deliveryDays?: number | null;
  revisionCount?: number | null;
  usageRights?: string | null;
  wordPricing?: {
    includedWords: number;
    wordsPerIncrement: number;
    pricePerIncrementCents: number;
  } | null;
}

/** A public listing page's data: the product, its packages, the videos it features. */
export interface PublicListing {
  organizationName: string;
  organizationSlug: string;
  listingId: string;
  listingSlug: string;
  kind: string;
  title: string;
  description: string;
  amountCents: number;
  currency: string;
  packages: PublicPackage[];
  /** Portfolio slugs, in the order quewd.com features them. */
  featured: string[];
}

export interface PublicReview {
  name: string;
  rating: number;
  excerpt: string;
  /** The listings the review was left on. */
  listings: string[];
}

/** The seller's imported rating, always shown with its source. */
export interface ReviewSummary {
  source: string;
  rating: number;
  reviewCount: number;
  verifiedAt: string;
  topRated: boolean;
}

export interface PublicProfile {
  handle: string;
  name: string;
  verified: boolean;
  /** `avatars/<avatar>.jpg` in V2's build. */
  avatar: string | null;
}

export async function loadListings(): Promise<PublicListing[]> {
  const data = await import('./listings.json');
  return (data.default as unknown as { listings: PublicListing[] }).listings;
}

export async function loadReviews(): Promise<{
  summary: ReviewSummary;
  reviews: PublicReview[];
}> {
  const data = await import('./reviews.json');
  return data.default as unknown as {
    summary: ReviewSummary;
    reviews: PublicReview[];
  };
}

export async function loadProfiles(): Promise<PublicProfile[]> {
  const data = await import('./profiles.json');
  return (data.default as unknown as { profiles: PublicProfile[] }).profiles;
}
