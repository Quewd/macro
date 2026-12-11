import { describe, expect, it } from 'vitest';
import { splitShowsBackdrop } from './split-backdrop';

describe('the cell field behind a split', () => {
  it('shows on every page but Explore', () => {
    for (const id of [
      'home',
      'agents',
      'tasks',
      'drive',
      'channels',
      'notifications',
      'settings',
    ])
      expect(splitShowsBackdrop({ type: 'component', id }, false)).toBe(true);
    expect(splitShowsBackdrop({ type: 'chat', id: 'session-1' }, false)).toBe(
      true
    );
    expect(
      splitShowsBackdrop({ type: 'component', id: 'explore' }, false)
    ).toBe(false);
  });

  it('stays off a spotlight floating over a page', () => {
    expect(splitShowsBackdrop({ type: 'component', id: 'home' }, true)).toBe(
      false
    );
  });
});
