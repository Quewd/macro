import { describe, expect, it } from 'vitest';
import { splitShowsBackdrop } from './split-backdrop';

describe('the cell field behind a split', () => {
  it('is off on every page, so the top bar is plain black', () => {
    for (const id of [
      'home',
      'agents',
      'drive',
      'notifications',
      'settings',
      'explore',
      'quips',
    ])
      expect(splitShowsBackdrop({ type: 'component', id }, false)).toBe(false);
    expect(splitShowsBackdrop({ type: 'chat', id: 'session-1' }, false)).toBe(
      false
    );
  });

  it('is off on a spotlight too', () => {
    expect(splitShowsBackdrop({ type: 'component', id: 'home' }, true)).toBe(
      false
    );
  });
});
