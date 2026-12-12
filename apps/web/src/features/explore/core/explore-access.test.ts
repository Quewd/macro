/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  exploreItemKey,
  needsAccount,
  parkExploreReturn,
  parseExploreItemKey,
  RETURN_TTL_MS,
  takeExploreReturn,
} from './explore-access';
import { liveHref } from './explore-model';

describe('needsAccount', () => {
  it.each([
    ['/studio'],
    ['/actors/offer?type=ugc'],
    ['/messages'],
    ['/talent/apply'],
  ])('asks a visitor to sign up for %s', (path) => {
    expect(needsAccount(liveHref(path))).toBe(true);
  });

  it.each([
    ['/portfolio?video=abc&from=explore'],
    ['/portfolio?group=shorts'],
    ['/explore/everything'],
    ['/connect#presets'],
    ['/services/reelroom/ugc-video'],
  ])('lets a visitor open %s without an account', (path) => {
    expect(needsAccount(liveHref(path))).toBe(false);
  });

  it('never gates a page off quewd.com or a look-alike path', () => {
    expect(needsAccount('https://example.com/studio')).toBe(false);
    expect(needsAccount(liveHref('/studios-showcase'))).toBe(false);
    expect(needsAccount('not a url')).toBe(false);
  });
});

describe('explore return', () => {
  beforeEach(() => sessionStorage.clear());

  it('hands back the parked item once', () => {
    const key = exploreItemKey(liveHref('/studio'), 1);
    parkExploreReturn(key);
    expect(takeExploreReturn()).toBe(key);
    expect(takeExploreReturn()).toBeNull();
  });

  it('drops an item parked too long ago', () => {
    parkExploreReturn(exploreItemKey(liveHref('/studio'), 0), 1000);
    expect(takeExploreReturn(1000 + RETURN_TTL_MS + 1)).toBeNull();
  });

  it('packs and unpacks an item key', () => {
    expect(parseExploreItemKey(exploreItemKey('https://a.b/c|d', 2))).toEqual({
      href: 'https://a.b/c|d',
      nth: 2,
    });
    expect(parseExploreItemKey('https://quewd.com/studio')).toBeNull();
  });

  it('is empty when nothing was parked', () => {
    expect(takeExploreReturn()).toBeNull();
  });
});

describe('V2 public pages', () => {
  it.each([
    '/portfolio?video=a&group=shorts',
    '/p/someone',
    '/services/reelroom/actors-offer',
    '/services/reelroom/create-a-professional-social-media-ad-video',
    '/auth/verify',
    '/auth/reset-password',
    '/share/tok',
    '/share/tok/a-title/share-id',
  ])('opens %s without an account', (path) => {
    expect(needsAccount(path)).toBe(false);
  });
});
