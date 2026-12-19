import type { ThemeV3 } from '../types/themeTypes';
import { floraTheme } from './flora';
import { lapisTheme } from './lapis';
import { moonTheme } from './moon';
import { paperTheme } from './paper';
import { quewdDarkTheme } from './quewd-dark';
import { quewdGruvboxTheme } from './quewd-gruvbox';
import { quewdLightTheme } from './quewd-light';
import { rainTheme } from './rain';
import { voidTheme } from './void';

// Ordered for the theme picker: dark themes first (led by Quewd Dark), then
// light themes (led by Quewd Light).
export const DEFAULT_THEMES = [
  quewdDarkTheme,
  quewdGruvboxTheme,
  voidTheme,
  moonTheme,
  rainTheme,
  quewdLightTheme,
  lapisTheme,
  floraTheme,
  paperTheme,
] satisfies ThemeV3[];
