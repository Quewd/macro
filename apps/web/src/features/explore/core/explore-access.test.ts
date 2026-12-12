/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  needsAccount,
  parkExploreReturn,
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
    parkExploreReturn(liveHref('/studio'));
    expect(takeExploreReturn()).toBe(liveHref('/studio'));
    expect(takeExploreReturn()).toBeNull();
  });

  it('is empty when nothing was parked', () => {
    expect(takeExploreReturn()).toBeNull();
  });
});
