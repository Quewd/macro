import {
  groupOf,
  type PortfolioGroup,
  type TileMedia,
  tileMedia,
} from '@app/features/explore/core/explore-model';
import { avatarFile } from '../data/poster-art';
import type {
  PublicListing,
  PublicPortfolioItem,
  PublicProfile,
  PublicReview,
} from '../data/public-data';

/**
 * What quewd.com's public pages show (/portfolio, /p/<handle>,
 * /services/<store>/<listing>), built from V2's own data. Every function
 * only uses its inputs.
 */

// ---------------------------------------------------------------------------
// Media addresses

/** Explore's services (V2's Explore page). */
export const SERVICES_HREF = '/explore';
/** The seller's main listing: where "Hire" goes. */
export const HIRE_HREF = '/services/reelroom/actors-offer';

const AMZ_DATE = /[?&]X-Amz-Date=(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/;
const AMZ_EXPIRES = /[?&]X-Amz-Expires=(\d+)/;

const TOKEN = /[?&]t=(\d+)\.|\/_t\/(\d+)\./;

/** When a signed media address stops working (Unix seconds), or null if unsigned. */
export function mediaExpiry(url: string): number | null {
  const token = TOKEN.exec(url);
  const tokenExpiry = token?.[1] ?? token?.[2];
  if (tokenExpiry && !url.includes('X-Amz-')) return Number(tokenExpiry);
  const date = AMZ_DATE.exec(url);
  const expires = AMZ_EXPIRES.exec(url);
  if (!date || !expires) return null;
  const [, y = 0, mo = 1, d = 0, h = 0, mi = 0, s = 0] = date.map(Number);
  const signedAt = Date.UTC(y, mo - 1, d, h, mi, s) / 1000;
  return signedAt + Number(expires[1]);
}

const playable = (url: string | null | undefined, nowSec: number) =>
  url && (mediaExpiry(url) ?? Number.POSITIVE_INFINITY) > nowSec ? url : null;

/** The full video a viewer plays: the delivered file, else the best loop that still works. */
export function viewerSource(
  item: PublicPortfolioItem,
  nowSec: number
): string | null {
  const candidates = [
    item.videoUrl,
    item.media4k?.loopH264Url,
    item.loopFhdUrl,
    item.media4k?.loopHdUrl,
    item.tileUrl,
  ];
  for (const url of candidates) {
    const ok = playable(url, nowSec);
    if (ok) return ok;
  }
  return null;
}

/** The viewer's still: the large poster first. */
export function viewerPoster(item: PublicPortfolioItem): string | null {
  return (
    item.media4k?.posterLargeUrl ||
    item.posterHdUrl ||
    item.posterUrl ||
    item.media4k?.posterSmallUrl ||
    null
  );
}

// ---------------------------------------------------------------------------
// /portfolio

export interface PublicVideoTile {
  key: string;
  slug: string;
  title: string;
  client: string;
  media: TileMedia;
  /** An app address (the router adds its base). */
  href: string;
  tall: boolean;
}

export function parseGroup(value: string | undefined | null): PortfolioGroup {
  return value === 'content' ? 'content' : 'shorts';
}

export function viewerHref(slug: string, group: PortfolioGroup): string {
  return `/portfolio?video=${encodeURIComponent(slug)}&group=${group}`;
}

const toTile = (item: PublicPortfolioItem): PublicVideoTile | null => {
  const group = groupOf(item);
  const media = tileMedia(item);
  if (!(group && media)) return null;
  return {
    key: item.id,
    slug: item.slug,
    title: item.title,
    client: item.client ?? '',
    media,
    href: viewerHref(item.slug, group),
    tall: group === 'shorts',
  };
};

/** Every video of a group, in feed order. */
export function portfolioTiles(
  portfolio: readonly PublicPortfolioItem[],
  group: PortfolioGroup
): PublicVideoTile[] {
  return portfolio.flatMap((item) => {
    if (groupOf(item) !== group) return [];
    const tile = toTile(item);
    return tile ? [tile] : [];
  });
}

export function findItem(
  portfolio: readonly PublicPortfolioItem[],
  slug: string | undefined | null
): PublicPortfolioItem | null {
  if (!slug) return null;
  return portfolio.find((item) => item.slug === slug) ?? null;
}

// ---------------------------------------------------------------------------
// /p/<handle>

/** `/@handle` (quewd.com's creator address) to `handle`. */
export function creatorHandle(
  item: Pick<PublicPortfolioItem, 'creator'>
): string | null {
  const href = item.creator?.href ?? '';
  return href.startsWith('/@') ? href.slice(2) : null;
}

export interface ProfileView {
  handle: string;
  name: string;
  verified: boolean;
  avatar: string | null;
  tiles: PublicVideoTile[];
}

export function profileView(
  profiles: readonly PublicProfile[],
  portfolio: readonly PublicPortfolioItem[],
  handle: string
): ProfileView | null {
  const profile = profiles.find((entry) => entry.handle === handle);
  if (!profile) return null;
  return {
    handle: profile.handle,
    name: profile.name,
    verified: profile.verified,
    avatar: profile.avatar ? avatarFile(profile.avatar) : null,
    tiles: portfolio.flatMap((item) => {
      if (creatorHandle(item) !== handle) return [];
      const tile = toTile(item);
      return tile ? [tile] : [];
    }),
  };
}

/** The address of a portfolio item's creator page, when it has one. */
export function creatorHref(
  item: Pick<PublicPortfolioItem, 'creator'>
): string | null {
  const handle = creatorHandle(item);
  return handle ? `/p/${encodeURIComponent(handle)}` : null;
}

// ---------------------------------------------------------------------------
// /services/<store>/<listing>

/** `$150`, `$14,800`, `$12.50`. */
export function formatPrice(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

export function findListing(
  listings: readonly PublicListing[],
  store: string,
  slug: string
): PublicListing | null {
  return (
    listings.find(
      (listing) =>
        listing.organizationSlug === store && listing.listingSlug === slug
    ) ?? null
  );
}

export interface ListingTier {
  key: string;
  /** Basic, Standard, Premium. */
  label: string;
  summary: string;
  price: string;
  deliverables: string[];
  deliveryDays: number | null;
  revisions: number | null;
  usageRights: string | null;
  /** "+$25 per 25 words after 150", when the script length changes the price. */
  wordPricing: {
    includedWords: number;
    wordsPerIncrement: number;
    pricePerIncrement: string;
  } | null;
}

/** A listing's packages, or one tier at the listing's own price when it has none. */
export function listingTiers(listing: PublicListing): ListingTier[] {
  if (listing.packages.length === 0)
    return [
      {
        key: listing.listingSlug,
        label: listing.title,
        summary: '',
        price: formatPrice(listing.amountCents),
        deliverables: [],
        deliveryDays: null,
        revisions: null,
        usageRights: null,
        wordPricing: null,
      },
    ];
  return listing.packages.map((pack) => {
    const [label, ...rest] = pack.title.split(' — ');
    return {
      key: pack.key,
      label: label ?? pack.title,
      summary: rest.join(' — '),
      price: formatPrice(pack.priceCents),
      deliverables: pack.deliverables,
      deliveryDays: pack.deliveryDays ?? null,
      revisions: pack.revisionCount ?? null,
      usageRights: pack.usageRights ?? null,
      wordPricing: pack.wordPricing
        ? {
            includedWords: pack.wordPricing.includedWords,
            wordsPerIncrement: pack.wordPricing.wordsPerIncrement,
            pricePerIncrement: formatPrice(
              pack.wordPricing.pricePerIncrementCents
            ),
          }
        : null,
    };
  });
}

/** The reviews left on this listing; the whole pool when none name it. */
export function reviewsForListing(
  reviews: readonly PublicReview[],
  slug: string
): { reviews: PublicReview[]; ownListing: boolean } {
  const own = reviews.filter((review) => review.listings.includes(slug));
  return own.length > 0
    ? { reviews: own, ownListing: true }
    : { reviews: [...reviews], ownListing: false };
}

/** The listing's featured portfolio videos, in its order. */
export function featuredTiles(
  listing: PublicListing,
  portfolio: readonly PublicPortfolioItem[]
): PublicVideoTile[] {
  return listing.featured.flatMap((slug) => {
    const item = findItem(portfolio, slug);
    const tile = item ? toTile(item) : null;
    return tile ? [tile] : [];
  });
}
