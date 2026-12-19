import type { ThemeV3 } from '../types/themeTypes';
import { floraTheme } from './flora';
import { lapisTheme } from './lapis';
import { moonTheme } from './moon';
import { paperTheme } from './paper';
import { macroDarkTheme } from './quewd-dark';
import { macroGruvboxTheme } from './quewd-gruvbox';
import { macroLightTheme } from './quewd-light';
import { rainTheme } from './rain';
import { voidTheme } from './void';

// Ordered for the theme picker: dark themes first (led by Quewd Dark), then
// light themes (led by Quewd Light).
export const DEFAULT_THEMES = [
  macroDarkTheme,
  macroGruvboxTheme,
  voidTheme,
  moonTheme,
  rainTheme,
  macroLightTheme,
  lapisTheme,
  floraTheme,
  paperTheme,
] satisfies ThemeV3[];
