import { isTauri } from '@core/util/platform';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getWebOrigin, QUEWD_WEB_ORIGIN } from './webOrigin';

vi.mock('@core/util/platform', () => ({
  isTauri: vi.fn(() => false),
}));

afterEach(() => {
  vi.mocked(isTauri).mockReturnValue(false);
});

describe('getWebOrigin', () => {
  it('shares quewd.com links from the desktop app', () => {
    vi.mocked(isTauri).mockReturnValue(true);
    expect(QUEWD_WEB_ORIGIN).toBe('https://quewd.com');
    expect(getWebOrigin()).toBe('https://quewd.com');
  });

  it('uses the page origin on the web', () => {
    expect(getWebOrigin()).toBe(window.location.origin);
  });
});
