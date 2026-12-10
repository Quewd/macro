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

  it('converts the colors formatOklch saves, exponents included', () => {
    expect(
      themeColorMetaValue(
        'oklch(0.23503112514957922 1.5265566588595902e-16 0deg / 1)'
      )
    ).toMatch(/^#1[0-9a-f]1[0-9a-f]1[0-9a-f]$|^#[0-9a-f]{3}$/);
    expect(themeColorMetaValue('oklch(0.98 0 0deg / 1)')).not.toBe('#0b0b0f');
    expect(themeColorMetaValue('#123456')).toBe('#123456');
  });

  it('falls back to the default for an empty color', () => {
    syncThemeColorMeta('');
    expect(meta.content).toBe('#0b0b0f');
  });
});
