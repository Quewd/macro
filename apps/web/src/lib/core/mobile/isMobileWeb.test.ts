import { describe, expect, it } from 'vitest';
import { isMobileWeb } from './isMobileWeb';

const device = (phone: boolean, native: boolean) => ({
  isMobile: () => phone,
  isNativeMobilePlatform: () => native,
});

describe('isMobileWeb', () => {
  it('is the phone website: a phone in a browser', () => {
    expect(isMobileWeb(device(true, false))).toBe(true);
  });

  it('keeps the iOS and Android apps on their dock', () => {
    expect(isMobileWeb(device(true, true))).toBe(false);
  });

  it('decides from the device it is given, every call', () => {
    let phone = true;
    const changing = {
      isMobile: () => phone,
      isNativeMobilePlatform: () => false,
    };
    expect(isMobileWeb(changing)).toBe(true);
    phone = false;
    expect(isMobileWeb(changing)).toBe(false);
  });

  it('leaves desktops and tablets alone', () => {
    expect(isMobileWeb(device(false, false))).toBe(false);
    expect(isMobileWeb(device(false, true))).toBe(false);
  });
});
