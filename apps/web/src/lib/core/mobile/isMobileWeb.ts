import { isMobile } from './isMobile';
import { isNativeMobilePlatform } from './isNativeMobilePlatform';

/** What decides the phone website; tests pass their own device. */
export type MobileWebDevice = {
  isMobile: () => boolean;
  isNativeMobilePlatform: () => boolean;
};

const THIS_DEVICE: MobileWebDevice = { isMobile, isNativeMobilePlatform };

/**
 * A phone in a browser, not the iOS or Android app. The phone website keeps
 * every destination in the menu its top bar opens and has no bottom dock; the
 * apps keep their dock.
 */
export function isMobileWeb(device: MobileWebDevice = THIS_DEVICE): boolean {
  return device.isMobile() && !device.isNativeMobilePlatform();
}
