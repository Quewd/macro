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

describe('early media tokens', () => {
  it('takes the answer index.html asked for, once, when it is well formed', async () => {
    const { takeEarlyMediaTokens } = await import('./media-tokens');
    const good = { expires: NOW_S + 5 * DAY, urls: { a: 'https://x/a?s=1' } };
    window.__exploreMediaTokens = Promise.resolve(good);
    expect(await takeEarlyMediaTokens()).toEqual(good);
    expect(await takeEarlyMediaTokens()).toBeNull();
  });

  it('ignores a failed or malformed early answer', async () => {
    const { takeEarlyMediaTokens } = await import('./media-tokens');
    window.__exploreMediaTokens = Promise.resolve(null);
    expect(await takeEarlyMediaTokens()).toBeNull();
    window.__exploreMediaTokens = Promise.resolve({ expires: 'x' });
    expect(await takeEarlyMediaTokens()).toBeNull();
  });
});
