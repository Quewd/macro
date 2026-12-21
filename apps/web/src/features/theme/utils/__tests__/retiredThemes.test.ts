import { describe, expect, it } from 'vitest';
import {
  currentThemeIdFor,
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  DEFAULT_THEMES,
} from '../../constants';

// Only Quewd's own themes are built in: the amber/orange (Ember, Satsuma),
// violet (Spirit, Decepticon) and inherited (Gruvbox, Void, Moon, Rain, Lapis,
// Flora, Paper) built-ins are gone from the picker, and a saved pick of one
// falls back to Quewd Dark or Quewd Light by its mode.
const RETIRED: Record<string, string> = {
  Ember: DEFAULT_DARK_THEME,
  Spirit: DEFAULT_DARK_THEME,
  Satsuma: DEFAULT_LIGHT_THEME,
  Decepticon: DEFAULT_LIGHT_THEME,
  'Quewd-Gruvbox': DEFAULT_DARK_THEME,
  Void: DEFAULT_DARK_THEME,
  Moon: DEFAULT_DARK_THEME,
  Rain: DEFAULT_DARK_THEME,
  Lapis: DEFAULT_LIGHT_THEME,
  Flora: DEFAULT_LIGHT_THEME,
  Paper: DEFAULT_LIGHT_THEME,
};

describe('retired built-in themes', () => {
  it('are not offered in Settings > Appearance', () => {
    const ids = DEFAULT_THEMES.map((theme) => theme.id as string);
    for (const id of Object.keys(RETIRED)) expect(ids).not.toContain(id);
  });

  it('leaves exactly Quewd Dark and Quewd Light', () => {
    const ids = DEFAULT_THEMES.map((theme) => theme.id as string);
    expect(ids).toEqual(['Quewd Dark', 'Quewd Light']);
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
    expect(currentThemeIdFor('Quewd Dark')).toBe('Quewd Dark');
    expect(currentThemeIdFor('my-theme')).toBe('my-theme');
  });
});
