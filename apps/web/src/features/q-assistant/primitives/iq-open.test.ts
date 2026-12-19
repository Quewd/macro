import { describe, expect, it } from 'vitest';
import { isIqContent, litNavRow } from './iq-open';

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

describe('iQ as its own page', () => {
  it('is open when the split shows the person’s thread', () => {
    expect(isIqContent({ type: 'agent', id: 's1' }, 's1')).toBe(true);
  });

  it('is not open for another agent session, another page or no thread', () => {
    expect(isIqContent({ type: 'agent', id: 's2' }, 's1')).toBe(false);
    expect(isIqContent({ type: 'component', id: 'home' }, 's1')).toBe(false);
    expect(isIqContent({ type: 'agent', id: 's1' }, undefined)).toBe(false);
    expect(isIqContent(undefined, 's1')).toBe(false);
  });
});
