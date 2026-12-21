import type { ThemeV3 } from '../types/themeTypes';
import { quewdDarkTheme } from './quewd-dark';
import { quewdLightTheme } from './quewd-light';

// Quewd's own themes only: Quewd Dark for dark mode, Quewd Light for light.
export const DEFAULT_THEMES = [
  quewdDarkTheme,
  quewdLightTheme,
] satisfies ThemeV3[];
