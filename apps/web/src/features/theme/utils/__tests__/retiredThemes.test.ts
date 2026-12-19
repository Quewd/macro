import { describe, expect, it } from 'vitest';
import {
  currentThemeIdFor,
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  DEFAULT_THEMES,
} from '../../constants';

// Quewd's colours are the blue ramp only: the amber/orange (Ember, Satsuma)
// and violet (Spirit, Decepticon) built-ins are gone from the picker, and a
// saved pick of one falls back to Quewd Dark or Quewd Light by its mode.
const RETIRED: Record<string, string> = {
  Ember: DEFAULT_DARK_THEME,
  Spirit: DEFAULT_DARK_THEME,
  Satsuma: DEFAULT_LIGHT_THEME,
  Decepticon: DEFAULT_LIGHT_THEME,
};

describe('retired gold and violet themes', () => {
  it('are not offered in Settings > Appearance', () => {
    const ids = DEFAULT_THEMES.map((theme) => theme.id as string);
    for (const id of Object.keys(RETIRED)) expect(ids).not.toContain(id);
  });

  it('keep Flora and the other built-ins', () => {
    const ids = DEFAULT_THEMES.map((theme) => theme.id as string);
    for (const id of [
      'Quewd Dark',
      'Quewd-Gruvbox',
      'Void',
      'Moon',
      'Rain',
      'Quewd Light',
      'Lapis',
      'Flora',
      'Paper',
    ]) {
      expect(ids).toContain(id);
    }
  });

  it('a saved pick falls back to Quewd Dark or Quewd Light by mode', () => {
    for (const [id, fallback] of Object.entries(RETIRED)) {
      expect(currentThemeIdFor(id)).toBe(fallback);
    }
    const byId = new Map(DEFAULT_THEMES.map((t) => [t.id as string, t]));
    expect(byId.get(DEFAULT_DARK_THEME)?.mode).toBe('dark');
    expect(byId.get(DEFAULT_LIGHT_THEME)?.mode).toBe('light');
  });

  it('leaves other saved ids alone', () => {
    expect(currentThemeIdFor('Flora')).toBe('Flora');
    expect(currentThemeIdFor('my-theme')).toBe('my-theme');
  });
});
