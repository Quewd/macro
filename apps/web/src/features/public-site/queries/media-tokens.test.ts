import { beforeEach, describe, expect, it } from 'vitest';
import { storedMediaTokens, storeMediaTokens } from './media-tokens';

const NOW_S = 1_800_000_000;
const DAY = 24 * 60 * 60;

describe('kept media tokens', () => {
  beforeEach(() => localStorage.clear());

  it('reuses an answer that still has more than a day left', () => {
    const tokens = { expires: NOW_S + 5 * DAY, urls: { a: 'https://x/a?s=1' } };
    storeMediaTokens(tokens);
    expect(storedMediaTokens(NOW_S * 1000)).toEqual(tokens);
  });

  it('asks again when a day or less is left, so no address is near its end', () => {
    storeMediaTokens({ expires: NOW_S + DAY, urls: {} });
    expect(storedMediaTokens(NOW_S * 1000)).toBeNull();
  });

  it('ignores damaged or missing storage', () => {
    expect(storedMediaTokens(NOW_S * 1000)).toBeNull();
    localStorage.setItem('quewd:explore-media-tokens:v1', '{nope');
    expect(storedMediaTokens(NOW_S * 1000)).toBeNull();
  });
});
