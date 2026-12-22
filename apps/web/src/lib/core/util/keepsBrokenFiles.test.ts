import { describe, expect, it } from 'vitest';
import { keepsBrokenFiles } from './keepsBrokenFiles';

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1',
  ipadAsMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15',
  macWebView:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)',
  macChrome:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
  android:
    'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36',
  firefox:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0',
};

describe('keepsBrokenFiles', () => {
  it('is WebKit: every iOS browser, Safari and the desktop web view', () => {
    expect(keepsBrokenFiles(UA.iphoneSafari, 5)).toBe(true);
    expect(keepsBrokenFiles(UA.iphoneChrome, 5)).toBe(true);
    expect(keepsBrokenFiles(UA.ipadAsMac, 5)).toBe(true);
    expect(keepsBrokenFiles(UA.macSafari, 0)).toBe(true);
    expect(keepsBrokenFiles(UA.macWebView, 0)).toBe(true);
  });

  it('is not Chromium or Firefox', () => {
    expect(keepsBrokenFiles(UA.macChrome, 0)).toBe(false);
    expect(keepsBrokenFiles(UA.android, 5)).toBe(false);
    expect(keepsBrokenFiles(UA.firefox, 0)).toBe(false);
  });
});
