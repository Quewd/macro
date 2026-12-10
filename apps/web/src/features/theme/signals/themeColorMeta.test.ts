import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME_COLOR_META,
  syncThemeColorMeta,
  themeColorMetaValue,
} from './themeSignals';

describe('theme-color meta', () => {
  let meta: HTMLMetaElement;

  beforeEach(() => {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = '#FFFFFF';
    document.head.append(meta);
  });

  afterEach(() => {
    meta.remove();
  });

  it('defaults to the dark page color', () => {
    expect(DEFAULT_THEME_COLOR_META).toBe('#0b0b0f');
    expect(themeColorMetaValue(undefined)).toBe('#0b0b0f');
    expect(themeColorMetaValue('')).toBe('#0b0b0f');
  });

  it('writes OKLCH page colors as hex', () => {
    syncThemeColorMeta('oklch(1 0 0deg / 1)');
    expect(meta.content.toLowerCase()).toMatch(/^#f{3}(f{3})?$/);
  });

  it('falls back to the default for an empty color', () => {
    syncThemeColorMeta('');
    expect(meta.content).toBe('#0b0b0f');
  });
});
