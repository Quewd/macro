import { describe, expect, it } from 'vitest';
import {
  currentThemeIdFor,
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
} from '../../constants';
import { modeAfterDarkDefault } from '../../signals/themeSignals';

describe('the one-time move to the dark default', () => {
  it('moves a saved system choice to dark and keeps light and dark', () => {
    expect(modeAfterDarkDefault('system')).toBe('dark');
    expect(modeAfterDarkDefault('dark')).toBe('dark');
    expect(modeAfterDarkDefault('light')).toBe('light');
  });
});

describe('theme ids saved before the rename', () => {
  it('reads the old built-in ids as the new ones and leaves others alone', () => {
    expect(currentThemeIdFor('Macro Dark')).toBe(DEFAULT_DARK_THEME);
    expect(currentThemeIdFor('Macro Light')).toBe(DEFAULT_LIGHT_THEME);
    expect(currentThemeIdFor('Macro-Gruvbox')).toBe(DEFAULT_DARK_THEME);
    expect(currentThemeIdFor('Quewd Dark')).toBe('Quewd Dark');
    expect(currentThemeIdFor('my-theme')).toBe('my-theme');
  });
});
