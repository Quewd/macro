import { describe, expect, it } from 'vitest';
import { litNavRow } from './iq-open';

describe('which nav row is lit', () => {
  it('lights Home on the home page', () => {
    expect(litNavRow({ homeShown: true, threadOpen: false })).toBe('home');
  });

  it('lights iQ, not Home, while iQ’s thread is open', () => {
    expect(litNavRow({ homeShown: true, threadOpen: true })).toBe('iq');
  });

  it('lights neither on another page', () => {
    expect(litNavRow({ homeShown: false, threadOpen: false })).toBeUndefined();
    expect(litNavRow({ homeShown: false, threadOpen: true })).toBeUndefined();
  });
});
