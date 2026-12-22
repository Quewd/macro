import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasGifSearch, klipyUrl } from './klipy';

describe('klipyUrl', () => {
  it('returns null without a key, so no request is made', () => {
    expect(klipyUrl('', 'featured', { limit: '20' })).toBeNull();
  });

  it('builds the search URL with the configured key', () => {
    const url = new URL(
      klipyUrl('k-test', 'search', { q: 'cat', limit: '5' }) ?? ''
    );
    expect(url.origin + url.pathname).toBe('https://api.klipy.com/v2/search');
    expect(url.searchParams.get('key')).toBe('k-test');
    expect(url.searchParams.get('q')).toBe('cat');
  });
});

describe('hasGifSearch', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is off without a key, which hides the GIF picker', () => {
    vi.stubEnv('VITE_KLIPY_API_KEY', '');
    expect(hasGifSearch()).toBe(false);
  });

  it('is on when the build has a key', () => {
    vi.stubEnv('VITE_KLIPY_API_KEY', 'k-test');
    expect(hasGifSearch()).toBe(true);
  });
});
