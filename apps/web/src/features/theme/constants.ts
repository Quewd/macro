import { DEFAULT_THEMES } from './themes';

type DefaultTheme = (typeof DEFAULT_THEMES)[number]['id'];

export const DEFAULT_LIGHT_THEME: DefaultTheme = 'Quewd Light';
export const DEFAULT_DARK_THEME: DefaultTheme = 'Quewd Dark';

/** Built-in theme ids saved before the rename, and the id each has now.
 *  Only Quewd's own themes are built in: a saved pick of a removed built-in
 *  (the inherited Gruvbox, Void, Moon, Rain, Lapis, Flora and Paper, and the
 *  amber and violet ones) becomes Quewd Dark or Quewd Light by its mode. */
const LEGACY_THEME_IDS: Record<string, string> = {
  'Macro Dark': 'Quewd Dark',
  'Macro Light': 'Quewd Light',
  'Macro-Gruvbox': 'Quewd Dark',
  'Quewd-Gruvbox': 'Quewd Dark',
  Void: 'Quewd Dark',
  Moon: 'Quewd Dark',
  Rain: 'Quewd Dark',
  Lapis: 'Quewd Light',
  Flora: 'Quewd Light',
  Paper: 'Quewd Light',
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
