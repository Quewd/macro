import { describe, expect, it } from 'vitest';
import {
  loadListings,
  loadProfiles,
  loadPublicPortfolio,
  loadReviews,
} from '../data/public-data';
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

const portfolio = await loadPublicPortfolio();
const listings = await loadListings();
const reviews = await loadReviews();
const profiles = await loadProfiles();
/** A day before the snapshot's 30-day addresses expire. */
const NOW = 1801440000 - 86400;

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

  it('never plays an expired address', () => {
    const expired = portfolio.find(
      (item) => (mediaExpiry(item.videoUrl ?? '') ?? 0) < NOW && item.videoUrl
    );
    expect(expired).toBeTruthy();
    if (expired) expect(viewerSource(expired, NOW)).not.toBe(expired.videoUrl);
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
    expect(own.length).toBeGreaterThan(20);
    expect(own.every((review) => review.listings.includes(slug))).toBe(true);
    expect(reviews.summary).toMatchObject({
      rating: 4.9,
      reviewCount: 1275,
      source: 'Fiverr',
    });
  });
});
