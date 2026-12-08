import { describe, expect, it } from 'vitest';
import { modeAfterDarkDefault } from '../../signals/themeSignals';

describe('the one-time move to the dark default', () => {
  it('moves a saved system choice to dark and keeps light and dark', () => {
    expect(modeAfterDarkDefault('system')).toBe('dark');
    expect(modeAfterDarkDefault('dark')).toBe('dark');
    expect(modeAfterDarkDefault('light')).toBe('light');
  });
});
