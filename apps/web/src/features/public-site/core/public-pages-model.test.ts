import { describe, expect, it } from 'vitest';
import subjectList from '../../../../../../services/image_proxy_service/data/explore-media-subjects.json';
import {
  loadFallbackTokens,
  loadListings,
  loadProfiles,
  loadPublicPortfolio,
  loadReviews,
} from '../data/public-data';
import { signMedia } from './media-tokens';
import { presignedFixture } from './presigned-fixture';
import {
  creatorHandle,
  findListing,
  listingTiers,
  mediaExpiry,
  parseGroup,
  portfolioTiles,
  profileView,
  reviewsForListing,
  viewerSource,
} from './public-pages-model';

/** A day before the signed addresses below expire. */
const NOW = 1801440000 - 86400;
/** The portfolio as the page has it: signed by the image proxy service. */
const portfolio = signMedia(
  await loadPublicPortfolio(),
  presignedFixture(subjectList, NOW + 86400)
);
const listings = await loadListings();
const reviews = await loadReviews();
const profiles = await loadProfiles();

describe('/portfolio', () => {
  it('shows every vertical video under Studio by Community and every wide one under Content', () => {
    const shorts = portfolioTiles(portfolio, 'shorts');
    const content = portfolioTiles(portfolio, 'content');
    expect(shorts.length).toBeGreaterThan(15);
    expect(content.length).toBeGreaterThan(5);
    for (const tile of [...shorts, ...content]) {
      expect(tile.href).toMatch(
        /^\/portfolio\?video=[^&]+&group=(shorts|content)$/
      );
      expect(tile.media.src).toMatch(/^https:\/\//);
    }
  });

  it('reads the group from the address and falls back to Studio by Community', () => {
    expect(parseGroup('content')).toBe('content');
    expect(parseGroup('nope')).toBe('shorts');
    expect(parseGroup(undefined)).toBe('shorts');
  });

  it('plays a video from an address that has not expired', () => {
    for (const item of portfolio) {
      const src = viewerSource(item, NOW);
      expect(src, item.slug).toBeTruthy();
      expect(mediaExpiry(src ?? '')).toBeGreaterThan(NOW);
    }
  });

  it('opens the whole video as one file, never a stream the player cannot read', () => {
    for (const item of portfolio) {
      expect(item.videoUrl, item.slug).toMatch(/\.mp4\?/);
      expect(viewerSource(item, NOW)).toBe(item.videoUrl);
    }
  });

  it('never plays an expired address', () => {
    const item = portfolio.find((entry) => entry.videoUrl && entry.tileUrl);
    expect(item).toBeTruthy();
    if (!item) return;
    expect(viewerSource(item, NOW + 2 * 86400)).toBeNull();
  });

  it('plays the bundled signatures when the service is unavailable', async () => {
    const fallback = signMedia(
      await loadPublicPortfolio(),
      await loadFallbackTokens()
    );
    const playable = fallback.filter(
      (item) => viewerSource(item, NOW) !== null
    );
    expect(playable.length).toBe(fallback.length);
  });

  it('plays nothing when the service signed nothing', async () => {
    const unsigned = signMedia(await loadPublicPortfolio(), {
      expires: 0,
      urls: {},
    });
    expect(unsigned.every((item) => viewerSource(item, NOW) === null)).toBe(
      true
    );
  });
});

describe('/p/<handle>', () => {
  it("shows a creator's name, avatar and their videos", () => {
    const view = profileView(profiles, portfolio, 'ericgrundhoefer');
    expect(view?.name).toBe('Eric Grundhoefer');
    expect(view?.avatar).toMatch(/ericgrundhoefer\.jpg/);
    expect(view?.tiles.length).toBeGreaterThan(40);
  });

  it('knows a creator from the portfolio address, and no one else', () => {
    expect(creatorHandle({ creator: { href: '/@ericgrundhoefer' } })).toBe(
      'ericgrundhoefer'
    );
    expect(profileView(profiles, portfolio, 'nobody-here')).toBeNull();
  });
});

describe('/services/<store>/<listing>', () => {
  it('finds every listing at its quewd.com address', () => {
    for (const listing of listings) {
      expect(findListing(listings, 'reelroom', listing.listingSlug)).toBe(
        listing
      );
    }
    expect(findListing(listings, 'other', listings[0].listingSlug)).toBeNull();
  });

  it('gives each package its price, inclusions, delivery and revisions', () => {
    const ugc = findListing(
      listings,
      'reelroom',
      'create-a-ugc-spokesperson-video-for-your-business-or-brand-i-am-male-creator'
    );
    const tiers = ugc ? listingTiers(ugc) : [];
    expect(tiers.map((tier) => [tier.label, tier.price])).toEqual([
      ['Basic', '$150'],
      ['Standard', '$300'],
      ['Premium', '$450'],
    ]);
    expect(tiers[0].deliverables).toContain('Raw 4K footage');
    expect(tiers[0].deliveryDays).toBe(2);
    expect(tiers[0].revisions).toBe(1);
  });

  it('gives a listing without packages one tier at its own price', () => {
    const funnel = findListing(listings, 'reelroom', 'funnel-package');
    expect(funnel && listingTiers(funnel).map((tier) => tier.price)).toEqual([
      '$14,800',
    ]);
  });

  it("shows that listing's own reviews", () => {
    const slug =
      'create-a-ugc-spokesperson-video-for-your-business-or-brand-i-am-male-creator';
    const own = reviewsForListing(reviews.reviews, slug);
    expect(own.ownListing).toBe(true);
    expect(own.reviews.length).toBeGreaterThan(20);
    expect(own.reviews.every((review) => review.listings.includes(slug))).toBe(
      true
    );
    expect(reviews.summary).toMatchObject({
      rating: 4.9,
      reviewCount: 1275,
      source: 'Fiverr',
    });
  });

  it("says when it shows the seller's reviews instead", () => {
    const pool = reviewsForListing(reviews.reviews, 'no-such-listing');
    expect(pool.ownListing).toBe(false);
    expect(pool.reviews).toHaveLength(reviews.reviews.length);
  });
});
