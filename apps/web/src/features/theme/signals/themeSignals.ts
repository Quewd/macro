import { makePersisted } from '@solid-primitives/storage';
import { createEffect, createMemo, createRoot, createSignal } from 'solid-js';
import {
  currentThemeIdFor,
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  DEFAULT_THEMES,
} from '../constants';
import type {
  ThemeColorTokens,
  ThemeV0,
  ThemeV1,
  ThemeV3,
} from '../types/themeTypes';
import { convertOklchTo, tryGetOklch } from '../utils/colorUtil';
import { resolveThemeColors } from '../utils/resolvedThemeColors';
import { withoutRetiredAccent } from '../utils/retired-accents';
import { normalizeThemeColorTokens } from '../utils/themeColorTokens';
import {
  convertThemev0v1,
  convertThemev1v2,
  convertThemev2v3,
} from '../utils/themeMigrations';
import { isThemeV2, isThemeV3 } from '../utils/themeValidation';

export const [isThemeSaved, setIsThemeSaved] = createSignal<boolean>(true);

/** A saved theme id, with ids saved before the rename read as their new id. */
function readSavedThemeId(raw: string): string {
  return currentThemeIdFor(JSON.parse(raw));
}

/** Resolved semantic colors used by index.html before the app loads. */
export const [htmlColor, setHtmlColor] = makePersisted(
  createSignal<{
    color: string;
    panel?: string;
    ink?: string;
    muted?: string;
    input?: string;
  }>({ color: '' }),
  { name: 'html-color-theme' }
);

/** Default page color, matching index.html's theme-color and boot shell. */
export const DEFAULT_THEME_COLOR_META = '#0b0b0f';

/** Points the browser chrome color (Safari/Chrome bars, iOS status bar) at the
 *  page color, so they match the app instead of flashing a default. */
export function syncThemeColorMeta(color: string | undefined): void {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  meta.setAttribute('content', themeColorMetaValue(color));
}

/** The page color as sRGB hex: browser chrome parsers don't all read OKLCH. */
export function themeColorMetaValue(color: string | undefined): string {
  if (!color) return DEFAULT_THEME_COLOR_META;
  const { l, c, h } = parseOklchChannels(color) ?? tryGetOklch(color);
  return convertOklchTo(l, c, h, 'hex');
}

const NUMBER = String.raw`([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)`;
const OKLCH_CHANNELS = new RegExp(
  String.raw`^oklch\(\s*${NUMBER}\s+${NUMBER}\s+${NUMBER}`,
  'i'
);

/** Reads formatOklch's output directly: colorjs.io misreads its exponent
 *  notation (`1.5e-16`) as a different color. */
function parseOklchChannels(
  color: string
): { l: number; c: number; h: number } | undefined {
  const channels = OKLCH_CHANNELS.exec(color.trim());
  if (!channels) return undefined;
  return {
    l: Number(channels[1]),
    c: Number(channels[2]),
    h: Number(channels[3]),
  };
}

// index.html paints the saved color before the bundle loads; this keeps it in
// step with live theme switches.
createRoot(() => {
  createEffect(() => syncThemeColorMeta(htmlColor().color));
});

export const [userThemes, setUserThemes] = makePersisted(
  createSignal<ThemeV3[]>([]),
  { name: 'macro-user-themes' }
);
setUserThemes(
  (userThemes() as unknown[]).flatMap((theme) => {
    if (isThemeV3(theme)) {
      return [
        {
          ...theme,
          colorTokens: withoutRetiredAccent(
            normalizeThemeColorTokens(theme.colorTokens, theme.mode)
          ),
        },
      ];
    }
    if (isThemeV2(theme)) return [convertThemev2v3(theme)];
    if (typeof theme !== 'object' || theme === null) return [];

    const version = (theme as { version?: unknown }).version;
    if (version === 1) {
      return [convertThemev2v3(convertThemev1v2(theme as ThemeV1))];
    }
    if (version === undefined || version === 0) {
      return [
        convertThemev2v3(convertThemev1v2(convertThemev0v1(theme as ThemeV0))),
      ];
    }
    return [];
  })
);

export const [currentThemeId, setCurrentThemeId] = makePersisted(
  createSignal<string>(DEFAULT_DARK_THEME),
  { name: 'macro-selected-theme', deserialize: readSavedThemeId }
);

export const themes = createRoot(() =>
  createMemo<ThemeV3[]>(() => [...DEFAULT_THEMES, ...userThemes()])
);

/** VNext colors currently rendered and edited in the document. */
export const [themeColorTokens, setThemeColorTokens] =
  createSignal<ThemeColorTokens>({});

/** Intrinsic mode of the currently rendered theme. */
export const [liveThemeMode, setLiveThemeMode] = createSignal<'light' | 'dark'>(
  'dark'
);

/** Shared concrete colors for integrations which cannot inherit CSS tokens. */
export const resolvedThemeColors = createRoot(() =>
  createMemo(() => resolveThemeColors(themeColorTokens(), liveThemeMode()))
);

/** Icons outside the app follow committed colors, not transient previews. */
export const [committedThemeAccent, setCommittedThemeAccent] =
  createSignal('#19c2ff');

// Per-mode theme preferences, persisted to localStorage. The active one is
// applied by systemThemeEffect / resolveActiveThemeId (themeUtils.ts): the light
// theme when themeMode is 'light' (or 'system' + OS light), the dark theme when
// 'dark' (or 'system' + OS dark).
export const [lightModeTheme, setLightModeTheme] = makePersisted(
  createSignal<string>(DEFAULT_LIGHT_THEME),
  { name: 'macro-light-mode-theme', deserialize: readSavedThemeId }
);

export const [darkModeTheme, setDarkModeTheme] = makePersisted(
  createSignal<string>(DEFAULT_DARK_THEME),
  { name: 'macro-dark-mode-theme', deserialize: readSavedThemeId }
);

/** The "Active theme" mode: pin a fixed light or dark theme, or follow the OS
 *  ('system'). Drives which per-mode theme (lightModeTheme/darkModeTheme) is
 *  live — see resolveActiveThemeId / systemThemeEffect in themeUtils. */
export type ThemeMode = 'light' | 'dark' | 'system';

/** Fallback for the initial themeMode, migrating the pre-"Active theme" setting
 *  (`macro-theme-should-match-system`) so returning users keep their appearance:
 *  auto-detect on → 'system'; auto-detect off (a pinned theme) → the fixed
 *  light/dark mode matching the previously-selected theme. Only used until the
 *  new `macro-theme-mode` key is written. */
/** The one-time move to Quewd's dark default: only 'system' changes. */
export function modeAfterDarkDefault(mode: ThemeMode): ThemeMode {
  return mode === 'system' ? 'dark' : mode;
}

function initialThemeMode(): ThemeMode {
  if (typeof localStorage === 'undefined') {
    return 'dark';
  }
  const legacy = localStorage.getItem('macro-theme-should-match-system');
  // Anyone who had auto-detect on keeps following the OS.
  if (legacy === 'true') {
    return 'system';
  }
  // New users: Quewd is dark by default.
  if (legacy !== 'false') {
    return 'dark';
  }
  // Auto-detect was off: pin to the mode matching the previously-selected theme
  // based on the explicit mode stored by V3.
  const pinned = themes().find((theme) => theme.id === currentThemeId());
  if (!pinned) {
    return 'system';
  }
  return pinned.mode;
}

export const [themeMode, setThemeMode] = makePersisted(
  createSignal<ThemeMode>(initialThemeMode()),
  { name: 'macro-theme-mode' }
);

// Quewd is dark. A 'system' choice saved before that is moved to dark once;
// picking System again afterwards is kept.
const DARK_DEFAULT_MIGRATED_KEY = 'quewd-theme-dark-default-migrated';
if (
  typeof localStorage !== 'undefined' &&
  localStorage.getItem(DARK_DEFAULT_MIGRATED_KEY) === null
) {
  setThemeMode(modeAfterDarkDefault(themeMode()));
  localStorage.setItem(DARK_DEFAULT_MIGRATED_KEY, '1');
}

const supportsMatchMedia =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function';

// Tracks the OS color scheme so the active theme can follow it when themeMode is
// 'system'.
export const [systemMode, setSystemMode] = createSignal<'dark' | 'light'>(
  supportsMatchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
);

if (supportsMatchMedia) {
  const darkModeQuery = window.matchMedia('(prefers-color-scheme: dark)');
  darkModeQuery.addEventListener('change', (e: MediaQueryListEvent) => {
    setSystemMode(e.matches ? 'dark' : 'light');
  });
}

// Theme-list filters: whether light and/or dark themes are shown in the list.
export const [showLightThemes, setShowLightThemes] = makePersisted(
  createSignal<boolean>(true),
  { name: 'macro-show-light-themes' }
);
export const [showDarkThemes, setShowDarkThemes] = makePersisted(
  createSignal<boolean>(true),
  { name: 'macro-show-dark-themes' }
);

export const [themeDepth, setThemeDepth] = createSignal<number>(0.15);
