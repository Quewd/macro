import { describe, expect, it } from 'vitest';
import { klipyUrl } from './klipy';

describe('klipyUrl', () => {
  it('returns null without a key, so no request is made', () => {
    expect(klipyUrl('', 'featured', { limit: '20' })).toBeNull();
  });

  it('builds the search URL with the configured key', () => {
    const url = new URL(klipyUrl('k-test', 'search', { q: 'cat', limit: '5' }) ?? '');
    expect(url.origin + url.pathname).toBe('https://api.klipy.com/v2/search');
    expect(url.searchParams.get('key')).toBe('k-test');
    expect(url.searchParams.get('q')).toBe('cat');
  });
});
