import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_HIDDEN_IDS, loadSidebarPrefs } from './use-sidebar-prefs';

const KEY = 'macro:sidebar:prefs';

describe('saved sidebar prefs', () => {
  afterEach(() => localStorage.clear());

  it('start with Studio in More', () => {
    expect(DEFAULT_HIDDEN_IDS).toContain('studio');
    expect(loadSidebarPrefs().hidden.has('studio')).toBe(true);
  });

  it('keep Studio in More when they were saved before it existed', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ version: 3, hidden: ['mail'], order: ['home', 'mail'] })
    );
    const prefs = loadSidebarPrefs();
    expect(prefs.hidden.has('studio')).toBe(true);
    expect(prefs.hidden.has('mail')).toBe(true);
  });

  it('respect a person who put Studio on the rail', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ version: 3, hidden: [], order: ['home', 'studio'] })
    );
    expect(loadSidebarPrefs().hidden.has('studio')).toBe(false);
  });
});
