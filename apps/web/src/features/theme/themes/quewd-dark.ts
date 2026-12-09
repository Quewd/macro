import type { ThemeV3 } from '../types/themeTypes';

/** Quewd dark: the ChatGPT/Codex desktop blacks (page #171717, navigation
 *  #1e1e1e, fields #2f2f2f, measured from the reference screenshots) with the
 *  Quewd blue ramp (#19C2FF / #089DEF / #0768D9) as the only accent colours.
 *  Red, orange and amber stay for late, urgent and warning states.
 *  Preferences saved as 'Quewd Dark' are read as this theme
 *  (`currentThemeIdFor`). */
export const macroDarkTheme = {
  id: 'Quewd Dark',
  name: 'Quewd Dark',
  version: 3,
  mode: 'dark',
  colorTokens: {
    'surface-0': '#171717',
    'surface-1': '#1e1e1e',
    'surface-2': '#232323',
    'surface-3': '#2a2a2a',
    'surface-4': '#2f2f2f',
    'content-0': 'oklch(1 0 21deg)',
    'content-1': 'oklch(0.83 0 21deg)',
    'content-2': 'oklch(0.75 0 21deg)',
    'content-3': 'oklch(0.63 0 21deg)',
    'content-4': 'oklch(0.55 0 21deg)',
    edge: 'var(--color-surface-4)',
    'edge-muted': 'var(--color-surface-2)',
    accent: '#19c2ff',
    red: 'oklch(0.75 0.2 25.331deg)',
    orange: 'oklch(0.75 0.2 47.604deg)',
    amber: 'oklch(0.75 0.2 70.08deg)',
    yellow: 'oklch(0.75 0.2 86.047deg)',
    lime: '#19c2ff',
    green: '#19c2ff',
    teal: '#19c2ff',
    cyan: '#19c2ff',
    blue: '#089def',
    violet: '#0768d9',
    purple: '#0768d9',
    pink: '#0768d9',
    surface: 'var(--layer-surface)',
    inset: 'var(--layer-inset)',
    ink: 'var(--color-content-0)',
    'ink-muted': 'var(--color-content-1)',
    'ink-subtle': 'var(--color-content-2)',
    'ink-disabled': 'var(--color-content-3)',
    'ink-placeholder': 'var(--color-content-4)',
    link: 'var(--color-accent)',
    'link-hover': 'var(--color-accent)',
    'link-visited': 'var(--color-accent)',
    // Rail and navigation draw on `page`, the open item on `panel`: the
    // navigation is the lighter #1e1e1e column, the page the darker #171717.
    page: 'var(--color-surface-1)',
    panel: 'var(--color-surface-0)',
    dialog: 'var(--color-surface-2)',
    menu: 'var(--color-surface-2)',
    tooltip: 'var(--color-surface-2)',
    toast: 'var(--color-surface-2)',
    input: 'var(--color-control)',
    'input-focus': 'var(--color-control)',
    message: 'var(--color-surface-1)',
    hover: 'color-mix(in oklch, var(--color-content-0) 3%, transparent)',
    active: 'color-mix(in oklch, var(--color-content-0) 6%, transparent)',
    selected: 'color-mix(in oklch, var(--color-accent) 8%, transparent)',
    success: 'var(--color-accent)',
    warning: 'var(--color-amber)',
    failure: 'var(--color-red)',
    // Keep mobile glass at its original lightness, independent of the page base.
    chrome: 'oklch(0.2 0 0deg)',
  },
} satisfies ThemeV3;
