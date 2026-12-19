import { DEFAULT_THEMES } from './themes';

type DefaultTheme = (typeof DEFAULT_THEMES)[number]['id'];

export const DEFAULT_LIGHT_THEME: DefaultTheme = 'Quewd Light';
export const DEFAULT_DARK_THEME: DefaultTheme = 'Quewd Dark';

/** Built-in theme ids saved before the rename, and the id each has now.
 *  The amber/orange (Ember, Satsuma) and violet (Spirit, Decepticon) themes
 *  were removed (Quewd's colours are the blue ramp only); a saved pick of one
 *  becomes Quewd Dark or Quewd Light, matching that theme's mode. */
const LEGACY_THEME_IDS: Record<string, string> = {
  'Macro Dark': 'Quewd Dark',
  'Macro Light': 'Quewd Light',
  'Macro-Gruvbox': 'Quewd-Gruvbox',
  Ember: 'Quewd Dark',
  Spirit: 'Quewd Dark',
  Satsuma: 'Quewd Light',
  Decepticon: 'Quewd Light',
};

/** The current id for a saved theme id; pre-rename ids map to their new one. */
export function currentThemeIdFor(id: string): string {
  return LEGACY_THEME_IDS[id] ?? id;
}

export { DEFAULT_THEMES };
